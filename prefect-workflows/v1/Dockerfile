# The v1 flows' image (ADR-0019 in teehr-cloud-core): Prefect and teehr-core's warehouse
# writer and builders (PyIceberg, DuckDB). No legacy teehr, Spark or JVM. Built twice:
# teehr-prefect-v1, and teehr-prefect-v1-icechunk with teehr-icechunk for the gridded flows.
FROM prefecthq/prefect:3.9.0-python3.12

# Prefer IPv6 for sources that offer it (NWM on GCS, PyPI), so their traffic skips the NAT
# gateway (see gai.conf).
COPY gai.conf /etc/gai.conf

# A teehr-core commit (an archive URL: the image has no git); project.garden.yml's
# teehrCoreVersion.
ARG TEEHR_CORE_VERSION

RUN pip install --no-cache-dir \
    "teehr-core[engine,iceberg,fetch] @ https://github.com/RTIInternational/teehr-core/archive/${TEEHR_CORE_VERSION}.zip"

# The gridded image only: a teehr-icechunk commit (project.garden.yml's
# teehrIcechunkVersion) with its ingest, format and mean areal extras. No [prefect] extra:
# Prefect comes from the base image and must not be changed by pip. exactextract (mean areal)
# has Linux wheels for x86_64 only: elsewhere (KinD on Apple silicon) it builds from source,
# against GEOS.
ARG TEEHR_ICECHUNK_VERSION=
RUN if [ -n "${TEEHR_ICECHUNK_VERSION}" ]; then \
    if [ "$(uname -m)" != "x86_64" ]; then \
    apt-get update && apt-get install -y --no-install-recommends cmake g++ libgeos-dev \
    && rm -rf /var/lib/apt/lists/*; \
    fi; \
    pip install --no-cache-dir \
    "teehr-icechunk[ingest,hdf,grib,mean-areal] @ https://github.com/RTIInternational/teehr-icechunk/archive/${TEEHR_ICECHUNK_VERSION}.zip"; \
    fi

RUN groupadd -g 1000 prefect && useradd -u 1000 -g 1000 -m -d /home/prefect prefect \
    && mkdir -p /teehr-v1 && chown -R prefect:prefect /teehr-v1
COPY --chown=prefect:prefect prefect-local.yaml prefect-remote.yaml /teehr-v1/
COPY --chown=prefect:prefect flows/ /teehr-v1/flows/

WORKDIR /teehr-v1
ENV PYTHONPATH=/teehr-v1
USER prefect
