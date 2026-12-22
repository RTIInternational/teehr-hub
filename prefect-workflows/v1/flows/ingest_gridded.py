"""Ingest gridded sources into Icechunk repos, and build their map overviews, on the v1 image.

The legacy gridded ingest (``workflows/ingests/ingest_gridded_data.py``) on teehr-icechunk's
v1 line, with no legacy teehr: sources, vocabulary and the run model all come from the package.
Repos are laid out as legacy writes them, and keep the ``teehr:*`` attributes legacy readers
(mean areal values, the dashboard) use, so either can write a repo the other reads.

- ``ingest_gridded_data``: source files to ``/references``, optionally ``/data``, then overviews; the
  commit is reported to the control plane's repo registry (:mod:`flows.repos`).
- ``build_overviews``: rebuild a repo's overviews (e.g. after changing their factors).
- ``process_gridded_segment``: one segment of a run that fans out (``max_child_runs``).
"""

import logging
import time
from datetime import UTC, datetime, timedelta

import icechunk as ic
import pandas as pd
from prefect import flow, get_run_logger, task
from prefect.cache_policies import NO_CACHE
from teehr_icechunk import grid_utils as gu
from teehr_icechunk import ingest, overviews, ref_ingest
from teehr_icechunk import time_grid as tg
from teehr_icechunk.prefect import run_segment, runner
from teehr_icechunk.repo_const import DATA_GROUP_PATH, REFERENCES_GROUP_PATH
from teehr_icechunk.sources import ReferenceSource
from teehr_icechunk.vocabulary import record_teehr_attrs

from flows.gridded_inputs import BuildOverviewsDataInput, IngestGriddedDataInput
from flows.repos import PLATFORM, report_repo, served_prefix

# Show the package's progress in the run logs: PREFECT_LOGGING_EXTRA_LOGGERS attaches Prefect's
# handlers, not a level, so the logger would otherwise inherit the root's WARNING
logging.getLogger("teehr_icechunk").setLevel(logging.INFO)

#: The deployment parents fan segments out to.
CHILD_DEPLOYMENT = "process-gridded-segment/v1-process-gridded-segment"

configure_icechunk_s3_repo = task(gu.configure_icechunk_s3_repo, cache_policy=NO_CACHE)
write_references = task(ingest.write_references, cache_policy=NO_CACHE)
# Retried because reading source chunks can drop connections; each shard batch commits on its own
materialize_references = task(ingest.materialize_references, cache_policy=NO_CACHE, retries=3,
                              retry_delay_seconds=30)  # fmt: skip
open_reference_repo = task(ref_ingest.open_repo, cache_policy=NO_CACHE)
ingest_segment_references = task(ref_ingest.ingest_references, cache_policy=NO_CACHE)


@flow(flow_run_name="ingest-gridded-data", timeout_seconds=3 * 60 * 60)
def ingest_gridded_data(args: IngestGriddedDataInput) -> None:
    """Ingest a gridded source over a date range into its Icechunk repo.

    The source decides the repo's shape: analysis sources have one step per valid time,
    forecast sources one per (cycle, [member], lead). Every step has a slot on the repo's time
    grid, so steps can be written in any order and rewritten. Up to three stages run: source
    files to ``/references`` (the steps ``write_mode`` selects), ``/references`` to ``/data``
    (unless ``write_materialized`` is False), and the data group to the map overviews. Each
    stage processes the steps its upstream group changed, so a run that failed part-way is
    completed by the next one.

    References of reference sources (GRIB2 indexes, parsed NWM files) and every repo's
    overviews run in segments, in this run or fanned out as child runs (``max_child_runs``).

    Parameters
    ----------
    args : IngestGriddedDataInput
        The run's arguments; see the model.
    """
    source = args.source
    end_dt = to_naive_utc(args.end_dt)
    start_dt = _start(args, end_dt)
    started = tg.utc_now()

    if isinstance(source, ReferenceSource) and source.uses_run_model():
        repo = open_reference_repo(args)
        ingest_segment_references(args, start_dt, end_dt, runner=runner(args, CHILD_DEPLOYMENT),
                                  segment_steps=args.segment_steps, repo=repo)  # fmt: skip
    else:
        repo = _ingest_parsed_references(args, start_dt, end_dt)
    if args.write_materialized:
        materialize_references(repo, args)
    # Readers switch only once the group is complete; a repo can also change mode with no new files
    ingest.record_data_group(repo, DATA_GROUP_PATH if args.write_materialized else REFERENCES_GROUP_PATH)
    if args.build_overviews_on_ingest:
        build_overviews(args)
    # Last, so every group (new overview levels too) gets them
    record_teehr_attrs(repo, source.teehr_mappings())
    # Only repos runs read (xpublish-api's prefix) are registered; comparison copies aren't
    if args.base_prefix == served_prefix():
        location = f"s3://{args.dest_bucket}/{args.base_prefix}/{args.repo_name}"
        first, last = written_steps(repo, args.append_dim, started)
        report_repo(PLATFORM, args.repo_name, location, repo, mode=args.write_mode,
                    first_step=first, last_step=last)  # fmt: skip


@flow(flow_run_name="build-overviews", timeout_seconds=3 * 60 * 60)
def build_overviews(args: BuildOverviewsDataInput) -> None:
    """Build map overviews for the steps the data group changed.

    Reads only the steps the overviews lack or hold from an older write, and averages blocks of
    ``overview_factors`` pixels on the data's own grid into ``/overviews/<factor>``. Segments of
    whole shards run in this run, or fan out as child runs (``max_child_runs``).

    Parameters
    ----------
    args : BuildOverviewsDataInput
        The run's arguments; see the model.
    """
    overviews.build_overviews(args, runner=runner(args, CHILD_DEPLOYMENT))


@flow(flow_run_name="process-gridded-segment", timeout_seconds=3 * 60 * 60, retries=1)
def process_gridded_segment(
    args: dict, segment: dict, window: dict | None = None, stage: str = "references"
) -> None:
    """Run one segment of a gridded run that fans out, started by its parent.

    Writes the segment's chunks and commits them; the parent records the steps once every
    segment is done.

    Parameters
    ----------
    args : dict
        The parent run's arguments: an ingest's or an overview build's.
    segment : dict
        The segment's first and last append-axis slots (``start``, ``end``).
    window : dict, optional
        The ingest run's ``start`` and ``end``, which bound a references segment's steps.
    stage : str, default "references"
        ``references`` or ``overviews``.
    """
    model = IngestGriddedDataInput if stage == "references" else BuildOverviewsDataInput
    run_segment(model.model_validate(args), segment, window, stage)


def _ingest_parsed_references(
    args: IngestGriddedDataInput, start_dt: datetime, end_dt: datetime
) -> ic.Repository:
    """Write references from parsing each listed file (HDF5, Zarr, GeoTIFF); return the repo."""
    logger = get_run_logger()
    source = args.source
    credentials = source.credentials()
    repo = configure_icechunk_s3_repo(
        source.source_bucket,
        args.dest_bucket,
        prefix=f"{args.base_prefix}/{args.repo_name}",
        vc_credentials_kwargs=credentials,
        vc_store_kwargs=source.virtual_store_kwargs,
        **args.s3_storage_kwargs,
    )
    listing = source.list_files(start_dt, end_dt)
    logger.info(f"{len(listing)} file(s) published for {args.repo_name} from {start_dt} to {end_dt}.")
    origin = source.time_origin()
    tg.check_on_grid(listing.index.get_level_values(args.append_dim), origin, source.time_step)

    stored = tg.read_step_metadata(repo.readonly_session("main").store, REFERENCES_GROUP_PATH,
                                   args.append_dim)  # fmt: skip
    todo = tg.select_source_steps(listing, stored, args.write_mode)
    logger.info(f"{len(todo)} step(s) to write in '{args.write_mode}' mode.")
    if len(todo):
        started = time.perf_counter()
        blocks = ingest.virtual_blocks(todo, source, credentials, args)
        write_references(repo, blocks, todo, origin, source, args)
        logger.info(f"Parsed and wrote references for {len(todo)} step(s) in "
                    f"{time.perf_counter() - started:.1f}s.")  # fmt: skip
    return repo


def written_steps(repo: ic.Repository, dim: str, since) -> tuple:
    """The first and last step whose references were written at or after ``since`` (both None
    if none were): a forecast's cycles, else its valid times."""
    meta = tg.read_step_metadata(repo.readonly_session("main").store, REFERENCES_GROUP_PATH, dim)
    if meta is None or "updated_at" not in meta:
        return None, None
    times = meta.index.get_level_values(dim)[meta["updated_at"].to_numpy() >= since]
    return (times.min(), times.max()) if len(times) else (None, None)


def _start(args: IngestGriddedDataInput, end_dt: datetime) -> datetime:
    """Start from start_dt, else the lookback window before end_dt."""
    if args.start_dt is not None:
        return to_naive_utc(args.start_dt)
    if args.num_lookback_days is not None:
        return end_dt - timedelta(days=args.num_lookback_days)
    raise ValueError("Set start_dt or num_lookback_days.")


def to_naive_utc(dt: str | datetime | None) -> datetime:
    """Return a flow's datetime argument as naive UTC (None: now).

    The Prefect UI sends ISO strings with an offset; the package's time grids are naive UTC.
    """
    if dt is None:
        return datetime.now(UTC).replace(tzinfo=None)
    ts = pd.Timestamp(dt)
    if ts.tz is not None:
        ts = ts.tz_convert("UTC").tz_localize(None)
    return ts.to_pydatetime()
