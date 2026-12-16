"""The project's unit system.

Kratos has no units. It needs one consistent set, with gravity expressed in it, and then
every number it reads and writes is in that set. So the project chooses the set, the
user types every value in it, the deck carries those values verbatim, and the results
come back in it -- there is no conversion anywhere between the editor and Kratos.

Both systems on offer measure length in metres and time in seconds, which is why gravity
is 9.81 in each and why a deck in either one needs no constant changed:

| System | mass | length | time | force | stress | density |
|---|---|---|---|---|---|---|
| `SI` | kg | m | s | N | Pa | kg/m3 |
| `kN` | t | m | s | kN | kPa | t/m3 |

The one place values *are* converted is a deliberate switch of system
(`convert`, `convert_variables`), which rewrites the stored project once.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Final

DEFAULT: Final = "SI"


@dataclass(frozen=True)
class System:
    name: str
    mass: float            # this system's unit of mass, in kg
    length: float          # in m
    time: float            # in s
    title: str


SYSTEMS: dict[str, System] = {
    "SI": System("SI", 1.0, 1.0, 1.0, "SI (N, m, kg, s)"),
    "kN": System("kN", 1000.0, 1.0, 1.0, "kN, m, t, s"),
}

GRAVITY_SI = 9.81
"""m/s2. The gravitational acceleration a new project has (`Project.gravity_acceleration`),
and the one that turns a legacy file's unit weights into densities."""


@dataclass(frozen=True)
class Quantity:
    """A physical quantity: its dimension as exponents of (mass, length, time), and its
    label in each system. Two quantities can share a dimension and differ in label --
    a force and a moment per metre run are both M L T^-2."""
    name: str
    dimension: tuple[int, int, int]
    labels: dict[str, str]


def _q(name: str, dimension: tuple[int, int, int], si: str, kn: str) -> Quantity:
    return Quantity(name, dimension, {"SI": si, "kN": kn})


STRESS = _q("stress", (1, -1, -2), "Pa", "kPa")
FORCE = _q("force", (1, 1, -2), "N", "kN")
LINE_FORCE = _q("line force", (1, 0, -2), "N/m", "kN/m")
MOMENT_PER_LENGTH = _q("moment per length", (1, 1, -2), "N·m/m", "kN·m/m")
DENSITY = _q("density", (1, -3, 0), "kg/m³", "t/m³")
SPECIFIC_WEIGHT = _q("specific weight", (1, -2, -2), "N/m³", "kN/m³")
STIFFNESS_PER_AREA = _q("stiffness per area", (1, -2, -2), "N/m³", "kN/m³")
VISCOSITY = _q("viscosity", (1, -1, -1), "Pa·s", "kPa·s")
PERMEABILITY = _q("permeability", (0, 2, 0), "m²", "m²")
AREA = _q("area", (0, 2, 0), "m²", "m²")
INERTIA = _q("second moment of area", (0, 4, 0), "m⁴", "m⁴")
LENGTH = _q("length", (0, 1, 0), "m", "m")
ACCELERATION = _q("acceleration", (0, 1, -2), "m/s²", "m/s²")
VELOCITY = _q("velocity", (0, 1, -1), "m/s", "m/s")
FLOW_RATE = _q("flow rate per metre", (0, 2, -1), "m³/s/m", "m³/s/m")
TIME = _q("time", (0, 0, 1), "s", "s")
DIMENSIONLESS = _q("dimensionless", (0, 0, 0), "", "")
ANGLE = _q("angle", (0, 0, 0), "°", "°")
RADIAN = _q("angle in radians", (0, 0, 0), "rad", "rad")

QUANTITIES = {q.name: q for q in (STRESS, FORCE, LINE_FORCE, MOMENT_PER_LENGTH, DENSITY,
                                  SPECIFIC_WEIGHT, STIFFNESS_PER_AREA, VISCOSITY,
                                  PERMEABILITY, AREA, INERTIA, LENGTH, ACCELERATION,
                                  VELOCITY, FLOW_RATE, TIME, DIMENSIONLESS, ANGLE,
                                  RADIAN)}

VARIABLES: dict[str, Quantity] = {
    # Soil
    "YOUNG_MODULUS": STRESS, "POISSON_RATIO": DIMENSIONLESS,
    "GEO_POISSON_UNDRAINED": DIMENSIONLESS,
    "DENSITY_SOLID": DENSITY, "DENSITY_WATER": DENSITY, "POROSITY": DIMENSIONLESS,
    "BULK_MODULUS_SOLID": STRESS, "BULK_MODULUS_FLUID": STRESS,
    "DYNAMIC_VISCOSITY": VISCOSITY, "BIOT_COEFFICIENT": DIMENSIONLESS,
    "PERMEABILITY_XX": PERMEABILITY, "PERMEABILITY_YY": PERMEABILITY,
    "PERMEABILITY_ZZ": PERMEABILITY, "PERMEABILITY_XY": PERMEABILITY,
    "PERMEABILITY_YZ": PERMEABILITY, "PERMEABILITY_ZX": PERMEABILITY,
    "GEO_COHESION": STRESS, "GEO_FRICTION_ANGLE": ANGLE, "GEO_DILATANCY_ANGLE": ANGLE,
    "GEO_TENSILE_STRENGTH": STRESS,
    # A linear Coulomb hardening's slopes, per unit of plastic strain: Kratos takes the
    # angles' in radians, whatever the angles themselves are in.
    "GEO_COHESION_FUNCTION_COEFFICIENTS": STRESS,
    "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS": RADIAN,
    "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS": RADIAN,
    "K0_NC": DIMENSIONLESS, "K0_MAIN_DIRECTION": DIMENSIONLESS,
    "K0_VALUE_XX": DIMENSIONLESS, "K0_VALUE_YY": DIMENSIONLESS,
    "K0_VALUE_ZZ": DIMENSIONLESS, "OCR": DIMENSIONLESS,
    "POISSON_UNLOADING_RELOADING": DIMENSIONLESS,
    "SATURATED_SATURATION": DIMENSIONLESS, "RESIDUAL_SATURATION": DIMENSIONLESS,
    "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE": STRESS, "VAN_GENUCHTEN_GN": DIMENSIONLESS,
    "VAN_GENUCHTEN_GL": DIMENSIONLESS, "MINIMUM_RELATIVE_PERMEABILITY": DIMENSIONLESS,
    "PERMEABILITY_CHANGE_INVERSE_FACTOR": DIMENSIONLESS,
    # Interfaces
    "INTERFACE_NORMAL_STIFFNESS": STIFFNESS_PER_AREA,
    "INTERFACE_SHEAR_STIFFNESS": STIFFNESS_PER_AREA,
    # Structures
    "DENSITY": DENSITY, "CROSS_AREA": AREA, "AREA_EFFECTIVE_Y": AREA,
    "AREA_EFFECTIVE_Z": AREA, "I33": INERTIA, "I22": INERTIA,
    "TORSIONAL_INERTIA": INERTIA, "THICKNESS": LENGTH,
    "THICKNESS_EFFECTIVE_Y": LENGTH, "THICKNESS_EFFECTIVE_Z": LENGTH,
    "TRUSS_PRESTRESS_PK2": STRESS,
}
"""The dimension of each Kratos variable this application knows. A variable missing here
is still written as typed; only a change of unit system cannot convert it."""


def system(name: str) -> System:
    try:
        return SYSTEMS[name]
    except KeyError:
        raise ValueError(f"unknown unit system {name!r}; one of {sorted(SYSTEMS)}") \
            from None


def gravity(name: str, acceleration_si: float = GRAVITY_SI) -> float:
    """The gravitational acceleration `acceleration_si`, in m/s2, in the system `name`."""
    s = system(name)
    return acceleration_si * s.time ** 2 / s.length


def _unit(quantity: Quantity, s: System) -> float:
    m, l, t = quantity.dimension
    return s.mass ** m * s.length ** l * s.time ** t


def convert(value: float, quantity: Quantity, source: str, target: str) -> float:
    """`value`, a `quantity` in system `source`, expressed in system `target`."""
    return value * _unit(quantity, system(source)) / _unit(quantity, system(target))


def from_si(value: float, quantity: Quantity, target: str) -> float:
    return convert(value, quantity, "SI", target)


def label(quantity: Quantity, name: str) -> str:
    system(name)
    return quantity.labels[name]


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


WHOLE_NUMBERS = ("UDSM_NUMBER", "INDEX_OF_UMAT_C_PARAMETER", "INDEX_OF_UMAT_PHI_PARAMETER")
"""Counts and positions, not quantities: kept as they are, whole, as Kratos reads them."""


def _udsm_quantities(variables: dict) -> list[Quantity | None] | None:
    """The quantity of each of a UDSM soil's `UMAT_PARAMETERS`, from its library's model
    (`core.model.udsm`); None when the soil names no model the libraries hold."""
    if "UMAT_PARAMETERS" not in variables:
        return None
    from core.model import udsm
    model = udsm.find(variables.get("UDSM_NAME"), variables.get("UDSM_NUMBER"))
    return None if model is None else [p.quantity for p in model.parameters]


def convert_variables(variables: dict, source: str, target: str) -> tuple[dict, list[str]]:
    """A Kratos `Variables` block in `target`, and the names of the numeric entries it
    could not convert because their dimension is not known here. Order is kept. A UDSM
    soil's `UMAT_PARAMETERS` convert each by its library's unit."""
    out, unknown = {}, []
    udsm = _udsm_quantities(variables)
    for name, value in variables.items():
        if name in WHOLE_NUMBERS:
            out[name] = value
            continue
        if name == "UMAT_PARAMETERS" and udsm is not None and isinstance(value, list) \
                and len(value) == len(udsm):
            out[name] = [convert(float(v), q, source, target) if q and _is_number(v) else v
                         for v, q in zip(value, udsm)]
            continue
        quantity = VARIABLES.get(name)
        if quantity is not None and _is_number(value):
            out[name] = convert(float(value), quantity, source, target)
            continue
        if quantity is None and (_is_number(value) or isinstance(value, list)):
            unknown.append(name)
        out[name] = value
    return out, unknown


# ── Changing the system of a whole project ──────────────────────────────────

_PROPERTY_SETS = ("materials", "beam_sections", "panel_sections", "anchor_sections",
                  "interface_sections")
_LOAD_QUANTITY = {"point": FORCE, "line": LINE_FORCE, "surface": STRESS}


def convert_project(payload: dict, target: str) -> tuple[dict, list[str]]:
    """A project document (`Project.model_dump`) re-expressed in system `target`, and
    notes on anything that could not be converted.

    Every value that carries a mass converts -- property-set variables by their Kratos
    name, loads, pressures, the water's weight, prestress, tendon limits. Geometry does
    not: both systems are in metres and seconds.
    """
    source = payload.get("unit_system", DEFAULT)
    system(source), system(target)
    out = dict(payload)
    out["unit_system"] = target
    if source == target:
        return out, []
    notes: list[str] = []

    def value(v, quantity):
        return None if v is None else convert(v, quantity, source, target)

    for collection in _PROPERTY_SETS:
        converted = []
        for entry in payload.get(collection, []):
            variables, unknown = convert_variables(entry.get("variables", {}), source, target)
            entry = {**entry, "variables": variables}
            if unknown:
                notes.append(f"{entry.get('name', entry.get('id'))}: "
                             f"{', '.join(unknown)} kept as typed -- their units are not "
                             f"known here; convert them to {system(target).title} by hand")
            if entry.get("tables"):
                notes.append(f"{entry.get('name', entry.get('id'))}: its Tables were kept "
                             "as typed; check their units")
            if collection == "anchor_sections":
                for key in ("tension_limit", "compression_limit"):
                    entry[key] = value(entry.get(key), FORCE)
            converted.append(entry)
        out[collection] = converted

    out["anchors"] = [{**a, "prestress": value(a.get("prestress", 0.0), STRESS)}
                      for a in payload.get("anchors", [])]
    out["loads"] = [{**load, "components": [value(c, _LOAD_QUANTITY[load.get("kind", "surface")])
                                            for c in load["components"]]}
                    for load in payload.get("loads", [])]
    out["normal_loads"] = [{**n, "pressure": value(n.get("pressure", 0.0), STRESS)}
                           for n in payload.get("normal_loads", [])]
    out["boundary_conditions"] = [
        {**c, "value": value(c.get("value", 0.0), STRESS),
         "pressure_tension_cut_off": value(c.get("pressure_tension_cut_off", 0.0), STRESS)}
        if c.get("kind") == "water_pressure" else c
        for c in payload.get("boundary_conditions", [])]
    # The values a stage gives a condition or a load (`Stage.condition_values`) are in
    # the project's units as the record's own are, and convert with them.
    kinds = {c.get("id"): c.get("kind") for c in payload.get("boundary_conditions", [])}
    kinds.update({load.get("id"): load.get("kind", "surface")
                  for load in payload.get("loads", [])})
    kinds.update({n.get("id"): "normal" for n in payload.get("normal_loads", [])})

    def stage_fields(kind: str | None, fields: dict) -> dict:
        fields = dict(fields)
        if kind == "water_pressure":
            for key in ("value", "pressure_tension_cut_off"):
                if key in fields:
                    fields[key] = value(fields[key], STRESS)
        elif kind == "normal" and "pressure" in fields:
            fields["pressure"] = value(fields["pressure"], STRESS)
        elif kind in _LOAD_QUANTITY and fields.get("components") is not None:
            fields["components"] = [value(c, _LOAD_QUANTITY[kind])
                                    for c in fields["components"]]
        return fields

    # So is the prestress a stage gives an anchor (`Stage.anchor_prestress`).
    out["stages"] = [
        {**stage, "condition_values": {
            id: stage_fields(kinds.get(id), fields)
            for id, fields in (stage.get("condition_values") or {}).items()},
         "anchor_prestress": {
            id: value(prestress, STRESS)
            for id, prestress in (stage.get("anchor_prestress") or {}).items()}}
        for stage in payload.get("stages", [])]
    fluid = payload.get("fluid")
    if isinstance(fluid, dict):
        out["fluid"] = {**fluid,
                        "specific_weight": value(fluid.get("specific_weight"),
                                                 SPECIFIC_WEIGHT),
                        "bulk_modulus": value(fluid.get("bulk_modulus"), STRESS),
                        "dynamic_viscosity": value(fluid.get("dynamic_viscosity"),
                                                   VISCOSITY)}
    return out, notes
