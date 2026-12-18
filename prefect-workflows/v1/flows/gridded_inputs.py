"""Arguments of the v1 gridded flows: teehr-icechunk's inputs, with this deployment's defaults and sources.

The repo flows (Icechunk ingests and their overviews) take teehr-icechunk's input models; this
module gives them this deployment's bucket, prefix and dims, and its sources: NWM forcing and the
GEFS v12 reforecast, both from :mod:`teehr_icechunk.sources`. The weights flow takes
:class:`BuildWeightsInput`.
"""

import os
from typing import Annotated, Any

from pydantic import BaseModel, Field
from pydantic.json_schema import SkipJsonSchema
from teehr_icechunk import models as ic_models
from teehr_icechunk.sources.gefs_reforecast import GEFSv12Reforecast
from teehr_icechunk.sources.nwm.forcing import NWMForcing

#: This deployment's sources, selected by their ``type``.
GriddedSourceType = Annotated[NWMForcing | GEFSv12Reforecast, Field(discriminator="type")]


class _Defaults(BaseModel):
    """This deployment's defaults for every gridded input; listed first in each model so they win."""

    dest_bucket: str = Field(
        default=os.getenv("ICECHUNK_BUCKET", ""),
        description="S3 bucket of the Icechunk repos",
    )
    base_prefix: str = Field(
        default=os.getenv("ICECHUNK_PREFIX", ""),
        description="Prefix of the Icechunk repos in the bucket",
    )
    x_dim: str = Field(default="x", description="The source's x dimension")
    y_dim: str = Field(default="y", description="The source's y dimension")


class BuildOverviewsDataInput(_Defaults, ic_models.BuildOverviewsDataInput):
    """Arguments of ``build_overviews``."""

    source: GriddedSourceType | None = Field(
        default=None,
        description=(
            "The gridded source, e.g. {'type': 'nwm'}; sets repo_name and the overview packing. "
            "Or set repo_name alone for a repo without a source here"
        ),
    )


# Also a BuildOverviewsDataInput of this deployment, so the ingest flow can pass its args on
class IngestGriddedDataInput(BuildOverviewsDataInput, ic_models.IngestGriddedDataInput):
    """Arguments of ``ingest_gridded_data``: ``source`` selects the source by its ``type``.

    The repo name, variable names and append axis come from the source and are kept off the
    flow's form.
    """

    source: GriddedSourceType = Field(
        ...,
        description="The gridded source, e.g. {'type': 'nwm', 'nwm_configuration': 'forcing_analysis_assim'}",
    )
    # Hidden again: pydantic takes inherited fields from the first base, which shows them, and
    # the Prefect UI would send their defaults
    repo_name: SkipJsonSchema[str | None] = None
    append_dim: SkipJsonSchema[str | None] = None
    xconcat_kwargs: dict[str, Any] = Field(
        default={
            "coords": "minimal",
            "data_vars": "minimal",
            "compat": "override",
            "join": "override",
            "combine_attrs": "override",
        },
        description="Extra keyword arguments to xr.concat when building the virtual dataset",
    )


class BuildWeightsInput(_Defaults):
    """Arguments of ``build_weights``: a layer's coverage weights on a repo's grid."""

    repo_name: str = Field(..., description="The Icechunk repo whose grid the weights index")
    layer: str = Field(
        ..., description="The layer whose polygons are weighted (`<name>`, or `public.<name>`)"
    )
    namespace: str = Field(default="public", description="The project the weights dataset is in")
    grid_variable_name: str | None = Field(
        default=None,
        description="Variable used as the grid's template (its geometry only); default: the first",
    )
    grid_name: str | None = Field(
        default=None,
        description="The grid's name; defaults to the repo's grid_name, and must match it",
    )
    weights_method: str = Field(
        default="exactextract_coverage",
        description="How the weights are computed; another method means another weights dataset",
    )
    min_valid_coverage: float = Field(
        default=0.9,
        ge=0,
        le=1,
        description="Polygons with less of their area inside the grid are dropped",
    )
    dataset_name: str | None = Field(
        default=None,
        description=(
            "Name for the weights dataset if the layer has none on this grid yet; "
            "defaults to <grid_name>_<layer>_weights"
        ),
    )
    s3_storage_kwargs: dict[str, Any] = Field(
        default={"from_env": True},
        description="Extra keyword arguments to ic.s3_storage for the repo",
    )
