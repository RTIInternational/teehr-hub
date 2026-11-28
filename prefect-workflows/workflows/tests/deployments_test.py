"""Every deployment's parameters validate against its flow, with no argument the flow's input model doesn't define.

Input models ignore unknown fields, so a setting left in a deployment after its field is removed would be dropped
silently; this test catches it.
"""
import importlib.util
import sys
from pathlib import Path

import pytest
import yaml
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parents[2]
DEPLOYMENTS = [
    (file, d) for file in ("prefect-remote.yaml", "prefect-local.yaml")
    for d in yaml.safe_load((ROOT / file).read_text())["deployments"]
]


def _flow(entrypoint: str):
    path, name = entrypoint.split(":")
    path = ROOT / path
    # Flows import their neighbours by plain name, as Prefect runs them from their directory
    if str(path.parent) not in sys.path:
        sys.path.insert(0, str(path.parent))
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = sys.modules.get(path.stem) or importlib.util.module_from_spec(spec)
    if path.stem not in sys.modules:
        sys.modules[path.stem] = module
        spec.loader.exec_module(module)
    return getattr(module, name)


def _unknown_fields(model: type[BaseModel], values: dict) -> set[str]:
    return set(values) - set(model.model_fields)


@pytest.mark.parametrize("file, deployment", DEPLOYMENTS, ids=[f"{f}:{d['name']}" for f, d in DEPLOYMENTS])
def test_deployment_parameters_validate(file, deployment):
    parameters = deployment.get("parameters")
    if not parameters:
        pytest.skip("Its runs get their parameters from the caller (e.g. a parent's child runs).")
    flow = _flow(deployment["entrypoint"])
    flow.validate_parameters(parameters)
    for name, value in parameters.items():
        annotation = flow.fn.__annotations__.get(name)
        if isinstance(annotation, type) and issubclass(annotation, BaseModel) and isinstance(value, dict):
            assert not _unknown_fields(annotation, value), f"{name} has fields {annotation.__name__} doesn't define"
