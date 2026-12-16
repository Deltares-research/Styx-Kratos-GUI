/* Generated fixture -- what a new soil or structure starts as, in the one document
   the GUI (property-sets.js, material-library.js, beams.js, anchors.js, interfaces.js,
   loads.js, normal-loads.js) and the command line (core/model/drafts.py) are both held
   to. See tests/test_draft_parity.py, which writes and compares it, and
   frontend/tests/test-drafts.js, which reads it.

   Not hand-edited. `python tests/test_draft_parity.py --write` rebuilds it.
*/
window.DRAFTS_FIXTURE =
{
  "soil_laws": {
    "2": "GeoLinearElasticPlaneStrain2DLaw",
    "3": "GeoIncrementalLinearElastic3DLaw"
  },
  "soil_defaults": {
    "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
    "YOUNG_MODULUS": 10000000.0,
    "POISSON_RATIO": 0.3,
    "DENSITY_SOLID": 1732.9255861365953,
    "POROSITY": 0.0,
    "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
    "SATURATED_SATURATION": 1.0,
    "RESIDUAL_SATURATION": 1e-10
  },
  "soil_models": {
    "derived": [
      {
        "title": "a new elastic soil",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10
        },
        "system": "SI",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000000.0,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001,
          "K0_NC": 0.4285714285714286
        },
        "computed": {
          "UNIT_WEIGHT_DRY": 17000.0,
          "UNIT_WEIGHT_SATURATED": 17000.0
        }
      },
      {
        "title": "a new Mohr-Coulomb soil, in kN",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "system": "kN",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1.019367991845056,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000.0,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001,
          "K0_NC": 0.5
        },
        "computed": {
          "UNIT_WEIGHT_DRY": 17.0,
          "UNIT_WEIGHT_SATURATED": 17.0
        }
      },
      {
        "title": "a coupled soil with its own water",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.35,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "PERMEABILITY_XX": 3e-12
        },
        "system": "SI",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1000.0,
          "BULK_MODULUS_FLUID": 2000000000.0,
          "DYNAMIC_VISCOSITY": 0.0013
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000000.0,
          "PERMEABILITY_YY": 3e-12,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001,
          "BIOT_COEFFICIENT": 0.9991666666666666,
          "K0_NC": 0.5
        },
        "computed": {
          "UNIT_WEIGHT_DRY": 11050.000000000002,
          "UNIT_WEIGHT_SATURATED": 14483.500000000002,
          "HYDRAULIC_CONDUCTIVITY_XX": 2.263846153846154e-05,
          "HYDRAULIC_CONDUCTIVITY_YY": 2.263846153846154e-05
        }
      },
      {
        "title": "a drained soil in a flow project",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "DENSITY_SOLID": 2000.0
        },
        "system": "SI",
        "flow": true,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000000.0,
          "PERMEABILITY_XX": 1.1574074074074074e-12,
          "PERMEABILITY_YY": 1.1574074074074074e-12,
          "BIOT_COEFFICIENT": 1.0
        },
        "computed": {
          "HYDRAULIC_CONDUCTIVITY_XX": 1.1574074074074073e-05,
          "HYDRAULIC_CONDUCTIVITY_YY": 1.1574074074074073e-05
        }
      },
      {
        "title": "a law of no model with a friction angle",
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "variables": {
          "GEO_FRICTION_ANGLE": 25.0
        },
        "system": "SI",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        },
        "derived": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "BULK_MODULUS_SOLID": 10000000000.0,
          "K0_NC": 0.5773817382593005
        },
        "computed": {}
      },
      {
        "title": "a drained soil carrying a permeability, written as it is",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "PERMEABILITY_XX": 3e-12
        },
        "system": "kN",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1.019367991845056,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000.0,
          "PERMEABILITY_YY": 3e-12
        },
        "computed": {}
      },
      {
        "title": "a coupled soil carrying a permeability, written as it is",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "PERMEABILITY_XX": 3e-12
        },
        "system": "kN",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1.019367991845056,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000.0,
          "PERMEABILITY_YY": 3e-12,
          "BIOT_COEFFICIENT": 1.0
        },
        "computed": {
          "HYDRAULIC_CONDUCTIVITY_XX": 3e-05,
          "HYDRAULIC_CONDUCTIVITY_YY": 3e-05
        }
      },
      {
        "title": "a blank soil",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10
        },
        "system": "SI",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000000.0,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001
        },
        "computed": {}
      },
      {
        "title": "a blank soil with the Van Genuchten law",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "RETENTION_LAW": "VanGenuchtenLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10
        },
        "system": "SI",
        "flow": false,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000000.0,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001,
          "VAN_GENUCHTEN_GL": 1.25
        },
        "computed": {}
      },
      {
        "title": "a coupled soil in a project with g = 10 m/s2",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.35,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "PERMEABILITY_XX": 3e-12
        },
        "system": "kN",
        "flow": false,
        "gravity": 10.0,
        "water": {
          "DENSITY_WATER": 1.0,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        },
        "derived": {
          "BULK_MODULUS_SOLID": 10000000.0,
          "PERMEABILITY_YY": 3e-12,
          "MINIMUM_RELATIVE_PERMEABILITY": 0.0001,
          "BIOT_COEFFICIENT": 0.16666666666666674,
          "K0_NC": 0.5
        },
        "computed": {
          "UNIT_WEIGHT_DRY": 11264.01630988787,
          "UNIT_WEIGHT_SATURATED": 11267.51630988787,
          "HYDRAULIC_CONDUCTIVITY_XX": 3e-05,
          "HYDRAULIC_CONDUCTIVITY_YY": 3e-05
        }
      }
    ],
    "water": [
      {
        "system": "SI",
        "specific_weight": null,
        "bulk_modulus": null,
        "viscosity": null,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2200000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        }
      },
      {
        "system": "kN",
        "specific_weight": null,
        "bulk_modulus": null,
        "viscosity": null,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1.019367991845056,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        }
      },
      {
        "system": "SI",
        "specific_weight": null,
        "bulk_modulus": 2000000000.0,
        "viscosity": null,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1019.367991845056,
          "BULK_MODULUS_FLUID": 2000000000.0,
          "DYNAMIC_VISCOSITY": 0.001
        }
      },
      {
        "system": "kN",
        "specific_weight": null,
        "bulk_modulus": null,
        "viscosity": 1.3e-06,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1.019367991845056,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1.3e-06
        }
      },
      {
        "system": "SI",
        "specific_weight": 9810.0,
        "bulk_modulus": 1e+20,
        "viscosity": 0.0013,
        "gravity": null,
        "water": {
          "DENSITY_WATER": 1000.0,
          "BULK_MODULUS_FLUID": 1e+20,
          "DYNAMIC_VISCOSITY": 0.0013
        }
      },
      {
        "system": "kN",
        "specific_weight": 10.0,
        "bulk_modulus": null,
        "viscosity": null,
        "gravity": 9.80665,
        "water": {
          "DENSITY_WATER": 1.0197162129779282,
          "BULK_MODULUS_FLUID": 2200000.0,
          "DYNAMIC_VISCOSITY": 1e-06
        }
      }
    ],
    "blank": {
      "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
      "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
      "SATURATED_SATURATION": 1.0,
      "RESIDUAL_SATURATION": 1e-10
    },
    "fill_choice": [
      {
        "title": "a blank soil made Mohr-Coulomb gets no strength",
        "before_law": "GeoLinearElasticPlaneStrain2DLaw",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {},
        "system": "SI",
        "filled": [
          "GEO_ENABLE_TENSION_CUT_OFF"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        }
      },
      {
        "title": "a complete soil made Mohr-Coulomb gets the defaults",
        "before_law": "GeoLinearElasticPlaneStrain2DLaw",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {},
        "system": "kN",
        "filled": [
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        }
      },
      {
        "title": "linear hardening on a complete soil brings its slopes",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {
          "GEO_COULOMB_HARDENING_TYPE": "Linear"
        },
        "system": "SI",
        "filled": [
          "GEO_COHESION_FUNCTION_COEFFICIENTS",
          "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS",
          "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 0.0,
          "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS": 0.0,
          "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS": 0.0
        }
      }
    ],
    "shown": [
      {
        "model": "linear_elastic",
        "variables": {},
        "flow": false,
        "shown": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "K0_NC"
        ]
      },
      {
        "model": "mohr_coulomb",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.35,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "flow": false,
        "shown": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "SATURATED_SATURATION",
          "RESIDUAL_SATURATION",
          "PERMEABILITY_XX",
          "PERMEABILITY_YY",
          "MINIMUM_RELATIVE_PERMEABILITY",
          "BULK_MODULUS_SOLID",
          "BIOT_COEFFICIENT",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF",
          "GEO_COULOMB_HARDENING_TYPE",
          "K0_NC"
        ]
      },
      {
        "model": "mohr_coulomb",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD"
        },
        "flow": false,
        "shown": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF",
          "GEO_COULOMB_HARDENING_TYPE",
          "K0_NC"
        ]
      },
      {
        "model": "linear_elastic",
        "variables": {
          "RETENTION_LAW": "VanGenuchtenLaw"
        },
        "flow": true,
        "shown": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "SATURATED_SATURATION",
          "RESIDUAL_SATURATION",
          "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE",
          "VAN_GENUCHTEN_GN",
          "PERMEABILITY_XX",
          "PERMEABILITY_YY",
          "MINIMUM_RELATIVE_PERMEABILITY",
          "VAN_GENUCHTEN_GL",
          "K0_NC"
        ]
      }
    ],
    "defaults": {
      "linear_elastic": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 10000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1732.9255861365953,
        "POROSITY": 0.0,
        "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
        "SATURATED_SATURATION": 1.0,
        "RESIDUAL_SATURATION": 1e-10
      },
      "mohr_coulomb": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 10000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1732.9255861365953,
        "POROSITY": 0.0,
        "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
        "SATURATED_SATURATION": 1.0,
        "RESIDUAL_SATURATION": 1e-10,
        "GEO_COHESION": 1000.0,
        "GEO_FRICTION_ANGLE": 30.0,
        "GEO_DILATANCY_ANGLE": 0.0,
        "GEO_ENABLE_TENSION_CUT_OFF": false
      }
    },
    "fill": [
      {
        "title": "a new Mohr-Coulomb soil",
        "before_law": null,
        "before": {},
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {},
        "system": "SI",
        "skip": [],
        "filled": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "SATURATED_SATURATION",
          "RESIDUAL_SATURATION",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "note": "Filled in from the Mohr-Coulomb defaults: GEO_DRAINAGE_TYPE, YOUNG_MODULUS, POISSON_RATIO, DENSITY_SOLID, POROSITY, RETENTION_LAW, SATURATED_SATURATION, RESIDUAL_SATURATION, GEO_COHESION, GEO_FRICTION_ANGLE, GEO_DILATANCY_ANGLE, GEO_ENABLE_TENSION_CUT_OFF."
      },
      {
        "title": "an elastic soil made Mohr-Coulomb keeps its cohesion",
        "before_law": "GeoLinearElasticPlaneStrain2DLaw",
        "before": {
          "GEO_COHESION": 5.0,
          "YOUNG_MODULUS": 20000.0
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {},
        "system": "kN",
        "skip": [],
        "filled": [
          "GEO_DRAINAGE_TYPE",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "SATURATED_SATURATION",
          "RESIDUAL_SATURATION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF"
        ],
        "after": {
          "GEO_COHESION": 5.0,
          "YOUNG_MODULUS": 20000.0,
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "note": "Filled in from the Mohr-Coulomb defaults: GEO_DRAINAGE_TYPE, POISSON_RATIO, DENSITY_SOLID, POROSITY, RETENTION_LAW, SATURATED_SATURATION, RESIDUAL_SATURATION, GEO_FRICTION_ANGLE, GEO_DILATANCY_ANGLE, GEO_ENABLE_TENSION_CUT_OFF."
      },
      {
        "title": "a Van Genuchten law brings its parameters",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {
          "RETENTION_LAW": "VanGenuchtenLaw"
        },
        "system": "kN",
        "skip": [],
        "filled": [
          "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE",
          "VAN_GENUCHTEN_GN"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "VanGenuchtenLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE": 2.611,
          "VAN_GENUCHTEN_GN": 1.377
        },
        "note": "Filled in from the Mohr-Coulomb defaults: VAN_GENUCHTEN_AIR_ENTRY_PRESSURE, VAN_GENUCHTEN_GN."
      },
      {
        "title": "a Van Genuchten parameter left out on purpose",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {
          "RETENTION_LAW": "VanGenuchtenLaw"
        },
        "system": "kN",
        "skip": [
          "VAN_GENUCHTEN_GN"
        ],
        "filled": [
          "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "VanGenuchtenLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "VAN_GENUCHTEN_AIR_ENTRY_PRESSURE": 2.611
        },
        "note": "Filled in from the Mohr-Coulomb defaults: VAN_GENUCHTEN_AIR_ENTRY_PRESSURE."
      },
      {
        "title": "the tension cut-off brings its tensile strength",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {
          "GEO_ENABLE_TENSION_CUT_OFF": true
        },
        "system": "kN",
        "skip": [],
        "filled": [
          "GEO_TENSILE_STRENGTH"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": true,
          "GEO_TENSILE_STRENGTH": 0.0
        },
        "note": "Filled in from the Mohr-Coulomb defaults: GEO_TENSILE_STRENGTH."
      },
      {
        "title": "a listed variable left out stays out",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {
          "YOUNG_MODULUS": 30000.0
        },
        "system": "kN",
        "skip": [],
        "filled": [
          "POROSITY"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 30000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "POROSITY": 0.0
        },
        "note": "Filled in from the Mohr-Coulomb defaults: POROSITY."
      },
      {
        "title": "a required variable left out comes back",
        "before_law": "GeoMohrCoulombLawPlaneStrain",
        "before": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "after_law": "GeoMohrCoulombLawPlaneStrain",
        "changes": {},
        "system": "kN",
        "skip": [],
        "filled": [
          "GEO_DILATANCY_ANGLE"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1.7329255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_DILATANCY_ANGLE": 0.0
        },
        "note": "Filled in from the Mohr-Coulomb defaults: GEO_DILATANCY_ANGLE."
      },
      {
        "title": "another law fills nothing",
        "before_law": "GeoLinearElasticPlaneStrain2DLaw",
        "before": {
          "YOUNG_MODULUS": 1.0
        },
        "after_law": "SmallStrainUDSM2DPlaneStrainLaw",
        "changes": {},
        "system": "SI",
        "skip": [],
        "filled": [],
        "after": {
          "YOUNG_MODULUS": 1.0
        },
        "note": null
      },
      {
        "title": "an old Mohr-Coulomb name is Mohr-Coulomb",
        "before_law": null,
        "before": {},
        "after_law": "GeoMohrCoulombWithTensionCutOff2D",
        "changes": {},
        "system": "SI",
        "skip": [],
        "filled": [
          "GEO_DRAINAGE_TYPE",
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "RETENTION_LAW",
          "SATURATED_SATURATION",
          "RESIDUAL_SATURATION",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF"
        ],
        "after": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "note": "Filled in from the Mohr-Coulomb defaults: GEO_DRAINAGE_TYPE, YOUNG_MODULUS, POISSON_RATIO, DENSITY_SOLID, POROSITY, RETENTION_LAW, SATURATED_SATURATION, RESIDUAL_SATURATION, GEO_COHESION, GEO_FRICTION_ANGLE, GEO_DILATANCY_ANGLE, GEO_ENABLE_TENSION_CUT_OFF."
      }
    ],
    "problem": [
      {
        "title": "a default Mohr-Coulomb soil",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "problem": null
      },
      {
        "title": "dilatancy above friction",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 35.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "problem": "GEO_DILATANCY_ANGLE cannot be larger than GEO_FRICTION_ANGLE."
      },
      {
        "title": "friction at 90 degrees",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 90.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "problem": "GEO_FRICTION_ANGLE must be below 90 degrees."
      },
      {
        "title": "tensile strength above the apex",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": true,
          "GEO_TENSILE_STRENGTH": 5000.0
        },
        "problem": "GEO_TENSILE_STRENGTH cannot be larger than GEO_COHESION / tan(GEO_FRICTION_ANGLE) = 1732.05."
      },
      {
        "title": "tensile strength above the apex, a large one",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 2000000.0,
          "GEO_FRICTION_ANGLE": 25.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": true,
          "GEO_TENSILE_STRENGTH": 10000000.0
        },
        "problem": "GEO_TENSILE_STRENGTH cannot be larger than GEO_COHESION / tan(GEO_FRICTION_ANGLE) = 4.28901e+06."
      },
      {
        "title": "tensile strength above the apex, a small one",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 2e-05,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": true,
          "GEO_TENSILE_STRENGTH": 1.0
        },
        "problem": "GEO_TENSILE_STRENGTH cannot be larger than GEO_COHESION / tan(GEO_FRICTION_ANGLE) = 3.4641e-05."
      },
      {
        "title": "a tensile strength with the cut-off off is not read",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_TENSILE_STRENGTH": 5000.0
        },
        "problem": null
      },
      {
        "title": "a tensile strength with no cut-off flag switches it on",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_TENSILE_STRENGTH": 5000.0
        },
        "problem": "GEO_TENSILE_STRENGTH cannot be larger than GEO_COHESION / tan(GEO_FRICTION_ANGLE) = 1732.05."
      },
      {
        "title": "an elastic soil is not held to it",
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 35.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false
        },
        "problem": null
      },
      {
        "title": "a linear hardening",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 100000.0,
          "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS": 0.0,
          "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS": 0.0
        },
        "problem": null
      },
      {
        "title": "a linear hardening that softens",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 0.0,
          "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS": -0.1,
          "GEO_DILATANCY_ANGLE_FUNCTION_COEFFICIENTS": 0.0
        },
        "problem": "GEO_FRICTION_ANGLE_FUNCTION_COEFFICIENTS cannot be negative."
      },
      {
        "title": "a slope with the hardening off is not read",
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COHESION_FUNCTION_COEFFICIENTS": -1.0
        },
        "problem": null
      }
    ],
    "required": [
      {
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {},
        "required": [
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY"
        ]
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {},
        "required": [
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE"
        ]
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_ENABLE_TENSION_CUT_OFF": true
        },
        "required": [
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_TENSILE_STRENGTH"
        ]
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_COULOMB_HARDENING_TYPE": "Linear"
        },
        "required": [
          "YOUNG_MODULUS",
          "POISSON_RATIO",
          "DENSITY_SOLID",
          "POROSITY",
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE"
        ]
      },
      {
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "variables": {},
        "required": []
      }
    ],
    "fresh_color": [
      {
        "used": [],
        "preferred": null,
        "color": "#d8c48a"
      },
      {
        "used": [
          "#D8C48A",
          "#8fa86b"
        ],
        "preferred": null,
        "color": "#6f8fa8"
      },
      {
        "used": [
          "#c4a86a"
        ],
        "preferred": "#c4a86a",
        "color": "#d8c48a"
      },
      {
        "used": [
          "#d8c48a"
        ],
        "preferred": "#c4a86a",
        "color": "#c4a86a"
      },
      {
        "used": [
          "#d8c48a",
          "#8fa86b",
          "#6f8fa8",
          "#c4785a",
          "#9a80b0",
          "#5fa89f",
          "#b08a6a",
          "#b0606f",
          "#7f9f3f",
          "#4f6f9f",
          "#d89a4a",
          "#8d8d99"
        ],
        "preferred": null,
        "color": "#c76b6b"
      },
      {
        "used": [
          "#d8c48a",
          "#8fa86b",
          "#6f8fa8",
          "#c4785a",
          "#9a80b0",
          "#5fa89f",
          "#b08a6a",
          "#b0606f",
          "#7f9f3f",
          "#4f6f9f",
          "#d89a4a",
          "#8d8d99",
          "#c78f70"
        ],
        "preferred": "#d8c48a",
        "color": "#c76b6b"
      },
      {
        "used": [
          "#d8c48a",
          "#8fa86b",
          "#6f8fa8",
          "#c4785a",
          "#9a80b0",
          "#5fa89f",
          "#b08a6a",
          "#b0606f",
          "#7f9f3f",
          "#4f6f9f",
          "#d89a4a",
          "#8d8d99",
          "#c76b6b"
        ],
        "preferred": null,
        "color": "#6bc786"
      }
    ],
    "unread": [
      {
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 14000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1834.8623853211009,
          "PERMEABILITY_XX": 1.1574074074074074e-14,
          "POROSITY": 0.0,
          "GEO_COHESION": 7000,
          "GEO_FRICTION_ANGLE": 30
        },
        "unread": [
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE"
        ]
      },
      {
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 1.0,
          "MY_OWN": 2.0,
          "PERMEABILITY_ZZ": 1e-12
        },
        "unread": [
          "GEO_COHESION",
          "GEO_FRICTION_ANGLE",
          "GEO_DILATANCY_ANGLE",
          "GEO_ENABLE_TENSION_CUT_OFF",
          "GEO_COULOMB_HARDENING_TYPE",
          "GEO_COHESION_FUNCTION_COEFFICIENTS"
        ]
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 14000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1834.8623853211009,
          "PERMEABILITY_XX": 1.1574074074074074e-14,
          "POROSITY": 0.0,
          "GEO_COHESION": 7000,
          "GEO_FRICTION_ANGLE": 30
        },
        "unread": []
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 1.0,
          "MY_OWN": 2.0,
          "PERMEABILITY_ZZ": 1e-12
        },
        "unread": []
      },
      {
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
          "YOUNG_MODULUS": 14000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1834.8623853211009,
          "PERMEABILITY_XX": 1.1574074074074074e-14,
          "POROSITY": 0.0,
          "GEO_COHESION": 7000,
          "GEO_FRICTION_ANGLE": 30
        },
        "unread": []
      },
      {
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "variables": {
          "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
          "YOUNG_MODULUS": 10000000.0,
          "POISSON_RATIO": 0.3,
          "DENSITY_SOLID": 1732.9255861365953,
          "POROSITY": 0.0,
          "RETENTION_LAW": "SaturatedBelowPhreaticLevelLaw",
          "SATURATED_SATURATION": 1.0,
          "RESIDUAL_SATURATION": 1e-10,
          "GEO_COHESION": 1000.0,
          "GEO_FRICTION_ANGLE": 30.0,
          "GEO_DILATANCY_ANGLE": 0.0,
          "GEO_ENABLE_TENSION_CUT_OFF": false,
          "GEO_COULOMB_HARDENING_TYPE": "Linear",
          "GEO_COHESION_FUNCTION_COEFFICIENTS": 1.0,
          "MY_OWN": 2.0,
          "PERMEABILITY_ZZ": 1e-12
        },
        "unread": []
      }
    ],
    "law_in": [
      {
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "dimension": 2,
        "result": "GeoLinearElasticPlaneStrain2DLaw"
      },
      {
        "law": "GeoLinearElasticPlaneStrain2DLaw",
        "dimension": 3,
        "result": "GeoIncrementalLinearElastic3DLaw"
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "dimension": 2,
        "result": "GeoMohrCoulombLawPlaneStrain"
      },
      {
        "law": "GeoMohrCoulombLawPlaneStrain",
        "dimension": 3,
        "result": "GeoMohrCoulombLaw3D"
      },
      {
        "law": "GeoMohrCoulombWithTensionCutOff2D",
        "dimension": 2,
        "result": "GeoMohrCoulombLawPlaneStrain"
      },
      {
        "law": "GeoMohrCoulombWithTensionCutOff2D",
        "dimension": 3,
        "result": "GeoMohrCoulombLaw3D"
      },
      {
        "law": "GeoMohrCoulombWithTensionCutOff3D",
        "dimension": 2,
        "result": "GeoMohrCoulombLawPlaneStrain"
      },
      {
        "law": "GeoMohrCoulombWithTensionCutOff3D",
        "dimension": 3,
        "result": "GeoMohrCoulombLaw3D"
      },
      {
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "dimension": 2,
        "result": "SmallStrainUDSM2DPlaneStrainLaw"
      },
      {
        "law": "SmallStrainUDSM2DPlaneStrainLaw",
        "dimension": 3,
        "result": "SmallStrainUDSM2DPlaneStrainLaw"
      }
    ]
  },
  "library": [
    {
      "id": "embankment",
      "model": "mohr_coulomb",
      "name": "Embankment",
      "color": "#c9b27c",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 14000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1834.8623853211009,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 7000,
        "GEO_FRICTION_ANGLE": 30
      }
    },
    {
      "id": "clay_shallow",
      "model": "mohr_coulomb",
      "name": "Clay, shallow",
      "color": "#8fa86b",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 2900000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1529.051987767584,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 5000,
        "GEO_FRICTION_ANGLE": 18
      }
    },
    {
      "id": "clay_deep",
      "model": "mohr_coulomb",
      "name": "Clay, deep",
      "color": "#6f8f5a",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 14000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1630.9887869520896,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 7000,
        "GEO_FRICTION_ANGLE": 18
      }
    },
    {
      "id": "organic_clay",
      "model": "mohr_coulomb",
      "name": "Organic clay",
      "color": "#7f8a6a",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 1400000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1427.1151885830784,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 5000,
        "GEO_FRICTION_ANGLE": 15
      }
    },
    {
      "id": "peat_shallow",
      "model": "mohr_coulomb",
      "name": "Peat, shallow",
      "color": "#8b6a4f",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 290000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1121.3047910295616,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 5000,
        "GEO_FRICTION_ANGLE": 15
      }
    },
    {
      "id": "peat_deep",
      "model": "mohr_coulomb",
      "name": "Peat, deep",
      "color": "#6e5240",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 290000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1121.3047910295616,
        "PERMEABILITY_XX": 1.1574074074074074e-14,
        "POROSITY": 0.0,
        "GEO_COHESION": 5000,
        "GEO_FRICTION_ANGLE": 15
      }
    },
    {
      "id": "clay_with_silt",
      "model": "mohr_coulomb",
      "name": "Clay with silt",
      "color": "#a3b48a",
      "r_inter": 0.5,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
        "YOUNG_MODULUS": 14000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1834.8623853211009,
        "PERMEABILITY_XX": 1.1574074074074073e-13,
        "POROSITY": 0.0,
        "GEO_COHESION": 5000,
        "GEO_FRICTION_ANGLE": 23
      }
    },
    {
      "id": "sand_with_clay",
      "model": "mohr_coulomb",
      "name": "Sand with clay",
      "color": "#c2b06a",
      "r_inter": 0.67,
      "interface_permeability": "Neutral",
      "variables": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 14000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1834.8623853211009,
        "PERMEABILITY_XX": 1.1574074074074074e-12,
        "POROSITY": 0.0,
        "GEO_COHESION": 3000,
        "GEO_FRICTION_ANGLE": 28
      }
    },
    {
      "id": "sand",
      "model": "mohr_coulomb",
      "name": "Sand",
      "color": "#e3cf8b",
      "r_inter": 0.67,
      "interface_permeability": "Neutral",
      "variables": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 30000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 2038.735983690112,
        "PERMEABILITY_XX": 3.472222222222222e-11,
        "POROSITY": 0.0,
        "GEO_COHESION": 1000,
        "GEO_FRICTION_ANGLE": 30
      }
    },
    {
      "id": "sand_permeable",
      "model": "mohr_coulomb",
      "name": "Sand, permeable",
      "color": "#d6a84e",
      "r_inter": 0.67,
      "interface_permeability": "Neutral",
      "variables": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 30000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 1936.7991845056065,
        "PERMEABILITY_XX": 5.2083333333333334e-11,
        "POROSITY": 0.0,
        "GEO_COHESION": 1000,
        "GEO_FRICTION_ANGLE": 30
      }
    },
    {
      "id": "sand_less_permeable",
      "model": "mohr_coulomb",
      "name": "Sand, less permeable",
      "color": "#bfb48e",
      "r_inter": 0.67,
      "interface_permeability": "Neutral",
      "variables": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 30000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 2038.735983690112,
        "PERMEABILITY_XX": 1.736111111111111e-11,
        "POROSITY": 0.0,
        "GEO_COHESION": 1000,
        "GEO_FRICTION_ANGLE": 30
      }
    },
    {
      "id": "bedrock",
      "model": "linear_elastic",
      "name": "Bedrock",
      "color": "#8d8d99",
      "r_inter": 1.0,
      "interface_permeability": "Impermeable",
      "variables": {
        "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
        "YOUNG_MODULUS": 2000000000.0,
        "POISSON_RATIO": 0.3,
        "DENSITY_SOLID": 2446.4831804281343,
        "PERMEABILITY_XX": 0.0,
        "POROSITY": 0.0
      }
    }
  ],
  "projects": {
    "section": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "one_without_material": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": null,
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": [
        "Soil_1"
      ]
    },
    "none_with_material": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": null,
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": null,
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": [
        "Soil_1",
        "Soil_2"
      ]
    },
    "section_kn": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "kN",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1.7329255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1.8348623853211008,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.5,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1.529051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1.783893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1.9367991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2.4464831804281344,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "dry": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": null,
      "boundary_conditions": [],
      "custom_parts": [],
      "soil_without_material": []
    },
    "lined": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": null,
      "boundary_conditions": [
        {
          "id": "waterline_1",
          "name": "Phreatic line 1",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Phreatic_Multi_Line",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": null,
          "x_coordinates": [
            0.0,
            25.0
          ],
          "y_coordinates": [
            -1.0,
            -1.0
          ],
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "section_pile_kn": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "kN",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1.7329255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1.8348623853211008,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.5,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1.529051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1.783893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1.9367991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2.4464831804281344,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [
        {
          "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7.85,
            "CROSS_AREA": 0.0198,
            "I33": 0.000552
          },
          "tables": {},
          "id": "beamsection_1",
          "name": "Sheet pile section",
          "spacing": 1.0
        }
      ],
      "panel_sections": [],
      "beams": [
        {
          "id": "beam_1",
          "name": "Sheet pile 1",
          "kind": "beam",
          "section": "beamsection_1",
          "points": [
            [
              12.5,
              0.0
            ],
            [
              12.5,
              -12.5
            ]
          ],
          "active": true,
          "derived_from": null
        }
      ],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "section_tall_pile": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 12.5,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        },
        {
          "id": "load_2d",
          "name": "LineLoad_1",
          "kind": "line",
          "x0": 1.0,
          "x1": 10.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": "load"
        }
      ],
      "beam_sections": [
        {
          "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7850.0,
            "CROSS_AREA": 0.0198,
            "I33": 0.000552
          },
          "tables": {},
          "id": "beamsection_1",
          "name": "Sheet pile section",
          "spacing": 1.0
        }
      ],
      "panel_sections": [],
      "beams": [
        {
          "id": "beam_1",
          "name": "Sheet pile 1",
          "kind": "beam",
          "section": "beamsection_1",
          "points": [
            [
              12.0,
              5.0
            ],
            [
              12.0,
              -6.0
            ]
          ],
          "active": true,
          "derived_from": null
        }
      ],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "pile": {
      "name": "Staged excavation",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 5.0,
      "domain": {
        "x0": 0.0,
        "x1": 60.0,
        "z0": 0.0,
        "z1": 10.0,
        "y_top": 0.0,
        "y_bottom": -40.0
      },
      "materials": [
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.0,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1e-08,
            "PERMEABILITY_YY": 1e-08,
            "PERMEABILITY_XY": 0.0,
            "GEO_COHESION": 2000.0,
            "GEO_FRICTION_ANGLE": 25.0,
            "K0_NC": 0.58
          },
          "tables": {},
          "id": "m_upper",
          "name": "Soft clay",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoLinearElasticPlaneStrain2DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 30000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.0,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1e-05,
            "PERMEABILITY_YY": 1e-05,
            "PERMEABILITY_XY": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 32.0,
            "K0_NC": 0.47
          },
          "tables": {},
          "id": "m_lower",
          "name": "Dense sand",
          "color": "#b08a6a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        }
      ],
      "layers": [
        {
          "id": "L_top",
          "name": "Soil_Top",
          "mat": "m_upper",
          "top": 0.0,
          "bottom": -7.0
        },
        {
          "id": "L_mid",
          "name": "Soil_Middle",
          "mat": "m_upper",
          "top": -7.0,
          "bottom": -10.0
        },
        {
          "id": "L_bot",
          "name": "Soil_Bottom",
          "mat": "m_lower",
          "top": -10.0,
          "bottom": -40.0
        }
      ],
      "lines": [
        {
          "id": "floor_1",
          "name": "Floor of lift 1",
          "points": [
            [
              0.0,
              -2.0
            ],
            [
              6.0,
              -2.0
            ]
          ]
        },
        {
          "id": "floor_2",
          "name": "Floor of lift 2",
          "points": [
            [
              0.0,
              -4.5
            ],
            [
              6.0,
              -4.5
            ]
          ]
        }
      ],
      "loads": [
        {
          "id": "surcharge",
          "name": "Load",
          "kind": "line",
          "x0": 6.0,
          "x1": 60.0,
          "y": 0.0,
          "y1": null,
          "thickness": 0.15,
          "components": [
            0.0,
            -10000.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        }
      ],
      "beam_sections": [
        {
          "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.0,
            "DENSITY": 7850.0,
            "CROSS_AREA": 0.015,
            "I33": 0.0003,
            "AREA_EFFECTIVE_Y": 0.0075
          },
          "tables": {},
          "id": "sheetpile",
          "name": "Sheet pile",
          "spacing": 1.0
        }
      ],
      "panel_sections": [],
      "beams": [
        {
          "id": "sheetpile",
          "name": "SheetPileWall",
          "kind": "beam",
          "section": "sheetpile",
          "points": [
            [
              6.0,
              0.0
            ],
            [
              6.0,
              -12.0
            ]
          ],
          "active": true,
          "derived_from": null
        }
      ],
      "anchor_sections": [
        {
          "constitutive_law": "TrussConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "CROSS_AREA": 0.002,
            "DENSITY": 0.0
          },
          "tables": {},
          "id": "strand",
          "name": "Strut",
          "spacing": 2.0,
          "tension_limit": null,
          "compression_limit": null
        }
      ],
      "anchors": [
        {
          "id": "strut",
          "name": "Strut",
          "kind": "anchor",
          "section": "strand",
          "head": [
            6.0,
            -1.0
          ],
          "tail": [
            5.0,
            -1.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "interface_sections": [
        {
          "constitutive_law": "GeoIncrementalLinearElasticInterfaceLaw",
          "variables": {},
          "tables": {},
          "id": "contact",
          "name": "Wall contact",
          "material": null,
          "r_inter": 0.67,
          "virtual_thickness": 0.5,
          "permeability": "Neutral"
        }
      ],
      "interfaces": [
        {
          "id": "wall_contact",
          "name": "Interface",
          "kind": "interface",
          "section": "contact",
          "structure": "sheetpile",
          "points": null,
          "side": "both",
          "stretch": null,
          "active": true
        }
      ],
      "normal_loads": [
        {
          "id": "water_1",
          "name": "WaterLoad_Stage1",
          "kind": "normal",
          "points": [
            [
              0.0,
              -2.0
            ],
            [
              6.0,
              -2.0
            ],
            [
              6.0,
              -1.0
            ]
          ],
          "fluid_pressure_type": "Hydrostatic",
          "pressure": 0.0,
          "reference_coordinate": -1.0,
          "active": true
        },
        {
          "id": "water_2",
          "name": "WaterLoad_Stage2",
          "kind": "normal",
          "points": [
            [
              0.0,
              -4.5
            ],
            [
              6.0,
              -4.5
            ],
            [
              6.0,
              -1.0
            ]
          ],
          "fluid_pressure_type": "Hydrostatic",
          "pressure": 0.0,
          "reference_coordinate": -1.0,
          "active": true
        },
        {
          "id": "water_3",
          "name": "WaterLoad_Stage3",
          "kind": "normal",
          "points": [
            [
              0.0,
              -7.0
            ],
            [
              6.0,
              -7.0
            ],
            [
              6.0,
              -1.0
            ]
          ],
          "fluid_pressure_type": "Hydrostatic",
          "pressure": 0.0,
          "reference_coordinate": -1.0,
          "active": true
        }
      ],
      "water": {
        "y": -1.0,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.0,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "solid": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 3,
      "unit_system": "SI",
      "section_offset": null,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        }
      ],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "blank": {
      "name": "Untitled project",
      "dimension": 2,
      "unit_system": "SI",
      "section_offset": 0.0,
      "domain": {
        "x0": 0.0,
        "x1": 20.0,
        "z0": -10.0,
        "z1": 10.0,
        "y_top": 0.0,
        "y_bottom": -15.0
      },
      "materials": [],
      "layers": [],
      "loads": [],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": null,
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "solid_blank": {
      "name": "Untitled project",
      "dimension": 3,
      "unit_system": "SI",
      "section_offset": null,
      "domain": {
        "x0": 0.0,
        "x1": 20.0,
        "z0": -10.0,
        "z1": 10.0,
        "y_top": 0.0,
        "y_bottom": -15.0
      },
      "materials": [],
      "layers": [],
      "loads": [],
      "beam_sections": [],
      "panel_sections": [],
      "beams": [],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": null,
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "solid_wall": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 3,
      "unit_system": "SI",
      "section_offset": null,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        }
      ],
      "beam_sections": [],
      "panel_sections": [
        {
          "constitutive_law": "LinearElasticPlaneStress2DLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7850.0,
            "THICKNESS": 0.4
          },
          "tables": {},
          "id": "panelsection_1",
          "name": "Wall section"
        }
      ],
      "beams": [
        {
          "id": "panel_1",
          "name": "Wall 1",
          "kind": "panel",
          "section": "panelsection_1",
          "footprint": [
            [
              12.5,
              6.25
            ],
            [
              12.5,
              18.75
            ]
          ],
          "y_top": 0.0,
          "y_toe": -12.5,
          "active": true,
          "derived_from": null
        }
      ],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    },
    "solid_member": {
      "name": "Deep excavation — Rotterdam Zuid",
      "dimension": 3,
      "unit_system": "SI",
      "section_offset": null,
      "domain": {
        "x0": 0.0,
        "x1": 25.0,
        "z0": 0.0,
        "z1": 25.0,
        "y_top": 0.0,
        "y_bottom": -25.0
      },
      "materials": [
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 15000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY_SOLID": 1732.9255861365953,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074073e-05,
            "PERMEABILITY_YY": 1.1574074074074073e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074073e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 1000.0,
            "GEO_FRICTION_ANGLE": 30.0
          },
          "tables": {},
          "id": "m1",
          "name": "Fill",
          "color": "#d8c48a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 25000000.0,
            "POISSON_RATIO": 0.28,
            "DENSITY_SOLID": 1834.8623853211009,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.736111111111111e-05,
            "PERMEABILITY_YY": 1.736111111111111e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.736111111111111e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 500.0,
            "GEO_FRICTION_ANGLE": 32.0
          },
          "tables": {},
          "id": "m2",
          "name": "Sand, loose",
          "color": "#c4a86a",
          "r_inter": 0.7,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 4000000.0,
            "POISSON_RATIO": 0.35,
            "DENSITY_SOLID": 1529.051987767584,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 1.1574074074074074e-09,
            "PERMEABILITY_YY": 1.1574074074074074e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 1.1574074074074074e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 5000.0,
            "GEO_FRICTION_ANGLE": 22.0
          },
          "tables": {},
          "id": "m3",
          "name": "Clay, soft",
          "color": "#8fa86b",
          "r_inter": 0.5,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "FULLY_COUPLED",
            "YOUNG_MODULUS": 12000000.0,
            "POISSON_RATIO": 0.33,
            "DENSITY_SOLID": 1783.893985728848,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-09,
            "PERMEABILITY_YY": 5.787037037037037e-09,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-09,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 15000.0,
            "GEO_FRICTION_ANGLE": 25.0
          },
          "tables": {},
          "id": "m4",
          "name": "Clay, stiff",
          "color": "#6f8fa8",
          "r_inter": 0.55,
          "interface_permeability": "Impermeable"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 45000000.0,
            "POISSON_RATIO": 0.25,
            "DENSITY_SOLID": 1936.7991845056065,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 5.787037037037037e-05,
            "PERMEABILITY_YY": 5.787037037037037e-05,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 5.787037037037037e-05,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0,
            "GEO_COHESION": 0.0,
            "GEO_FRICTION_ANGLE": 36.0
          },
          "tables": {},
          "id": "m5",
          "name": "Sand, dense",
          "color": "#b08a6a",
          "r_inter": 0.75,
          "interface_permeability": "Neutral"
        },
        {
          "constitutive_law": "GeoIncrementalLinearElastic3DLaw",
          "variables": {
            "GEO_DRAINAGE_TYPE": "CONSTANT_PW_FIELD",
            "YOUNG_MODULUS": 2000000000.0,
            "POISSON_RATIO": 0.2,
            "DENSITY_SOLID": 2446.4831804281343,
            "POROSITY": 0.3,
            "BULK_MODULUS_SOLID": 10000000000.0,
            "PERMEABILITY_XX": 0.0,
            "PERMEABILITY_YY": 0.0,
            "PERMEABILITY_XY": 0.0,
            "PERMEABILITY_ZZ": 0.0,
            "PERMEABILITY_YZ": 0.0,
            "PERMEABILITY_ZX": 0.0
          },
          "tables": {},
          "id": "m6",
          "name": "Bedrock",
          "color": "#8d8d99",
          "r_inter": 1.0,
          "interface_permeability": "Impermeable"
        }
      ],
      "layers": [
        {
          "id": "L1",
          "name": "Soil_1",
          "mat": "m2",
          "top": 0.0,
          "bottom": -8.0
        },
        {
          "id": "L2",
          "name": "Soil_2",
          "mat": "m4",
          "top": -8.0,
          "bottom": -25.0
        }
      ],
      "loads": [
        {
          "id": "load",
          "name": "SurfaceLoad_1",
          "kind": "surface",
          "x0": 1.0,
          "x1": 10.0,
          "z0": 14.0,
          "z1": 26.0,
          "y": null,
          "thickness": 0.25,
          "components": [
            0.0,
            -20000.0,
            0.0
          ],
          "distribution": "Uniform",
          "active": true,
          "derived_from": null
        }
      ],
      "beam_sections": [
        {
          "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7850.0,
            "CROSS_AREA": 0.0198,
            "I33": 0.000552
          },
          "tables": {},
          "id": "beamsection_1",
          "name": "Sheet pile section",
          "spacing": 1.0
        }
      ],
      "panel_sections": [],
      "beams": [
        {
          "id": "member_1",
          "name": "Member 1",
          "kind": "member",
          "section": "beamsection_1",
          "points": [
            [
              12.5,
              0.0,
              12.5
            ],
            [
              12.5,
              -12.5,
              12.5
            ]
          ],
          "active": true,
          "derived_from": null
        }
      ],
      "anchor_sections": [],
      "anchors": [],
      "interface_sections": [],
      "interfaces": [],
      "normal_loads": [],
      "water": {
        "y": -1.5,
        "margin": 3.0,
        "thickness": 0.06
      },
      "boundary_conditions": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "pore_pressure",
          "name": "Pore pressure",
          "kind": "water_pressure",
          "on": "domain",
          "face": null,
          "part": null,
          "points": null,
          "fluid_pressure_type": "Hydrostatic",
          "is_fixed": true,
          "value": 0.0,
          "reference_coordinate": -1.5,
          "x_coordinates": null,
          "y_coordinates": null,
          "z_coordinates": null,
          "pressure_tension_cut_off": 0.0,
          "active": true
        }
      ],
      "custom_parts": [],
      "soil_without_material": []
    }
  },
  "calls": [
    {
      "title": "a sheet pile down the middle",
      "call": "Beams.draft",
      "project": "section",
      "args": [
        "beam"
      ],
      "result": {
        "id": "beam_1",
        "name": "Sheet pile 1",
        "kind": "beam",
        "section": "beamsection_1",
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a sheet pile along given points, on the first profile",
      "call": "Beams.draftFromPoints",
      "project": "pile",
      "args": [
        [
          [
            20,
            0
          ],
          [
            20,
            -6
          ]
        ]
      ],
      "result": {
        "id": "beam_1",
        "name": "Sheet pile 1",
        "kind": "beam",
        "section": "sheetpile",
        "points": [
          [
            20.0,
            0.0
          ],
          [
            20.0,
            -6.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a sheet pile below the model is refused",
      "call": "Beams.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            12,
            0
          ],
          [
            12,
            -40
          ]
        ]
      ],
      "error": "The sheet pile must stay inside the model domain."
    },
    {
      "title": "a sheet pile standing out above the ground",
      "call": "Beams.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            12,
            5
          ],
          [
            12,
            -6
          ]
        ]
      ],
      "result": {
        "id": "beam_1",
        "name": "Sheet pile 1",
        "kind": "beam",
        "section": "beamsection_1",
        "points": [
          [
            12.0,
            5.0
          ],
          [
            12.0,
            -6.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a sheet pile wholly above the ground is refused",
      "call": "Beams.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            12,
            5
          ],
          [
            12,
            1
          ]
        ]
      ],
      "error": "A sheet pile may stand out above the ground, but part of it has to be in the soil."
    },
    {
      "title": "a sheet pile in the solid model is refused",
      "call": "Beams.draft",
      "project": "solid",
      "args": [
        "beam"
      ],
      "error": "A sheet pile is a 2D section object; switch to 2D, or create a wall instead."
    },
    {
      "title": "the profile a first sheet pile brings",
      "call": "Beams.sectionsFor",
      "project": "section",
      "args": [
        {
          "id": "beam_1",
          "name": "Sheet pile 1",
          "kind": "beam",
          "section": "beamsection_1",
          "points": [
            [
              12.5,
              0.0
            ],
            [
              12.5,
              -12.5
            ]
          ],
          "active": true
        }
      ],
      "result": [
        {
          "constitutive_law": "TimoshenkoBeamElasticConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7850.0,
            "CROSS_AREA": 0.0198,
            "I33": 0.000552
          },
          "tables": {},
          "id": "beamsection_1",
          "name": "Sheet pile section",
          "spacing": 1.0
        }
      ]
    },
    {
      "title": "a wall across the middle of the site",
      "call": "Beams.draft",
      "project": "solid",
      "args": [
        "panel"
      ],
      "result": {
        "id": "panel_1",
        "name": "Wall 1",
        "kind": "panel",
        "section": "panelsection_1",
        "footprint": [
          [
            12.5,
            6.25
          ],
          [
            12.5,
            18.75
          ]
        ],
        "y_top": 0.0,
        "y_toe": -12.5,
        "active": true
      }
    },
    {
      "title": "a wall along a given footprint",
      "call": "Beams.draftPanel",
      "project": "solid",
      "args": [
        [
          [
            5,
            5
          ],
          [
            5,
            20
          ]
        ]
      ],
      "result": {
        "id": "panel_1",
        "name": "Wall 1",
        "kind": "panel",
        "section": "panelsection_1",
        "footprint": [
          [
            5.0,
            5.0
          ],
          [
            5.0,
            20.0
          ]
        ],
        "y_top": 0.0,
        "y_toe": -12.5,
        "active": true
      }
    },
    {
      "title": "the shell a first wall brings",
      "call": "Beams.sectionsFor",
      "project": "solid",
      "args": [
        {
          "id": "panel_1",
          "name": "Wall 1",
          "kind": "panel",
          "section": "panelsection_1",
          "footprint": [
            [
              12.5,
              6.25
            ],
            [
              12.5,
              18.75
            ]
          ],
          "y_top": 0.0,
          "y_toe": -12.5,
          "active": true
        }
      ],
      "result": [
        {
          "constitutive_law": "LinearElasticPlaneStress2DLaw",
          "variables": {
            "YOUNG_MODULUS": 210000000000.0,
            "POISSON_RATIO": 0.3,
            "DENSITY": 7850.0,
            "THICKNESS": 0.4
          },
          "tables": {},
          "id": "panelsection_1",
          "name": "Wall section"
        }
      ]
    },
    {
      "title": "a member standing in the middle",
      "call": "Beams.draft",
      "project": "solid",
      "args": [
        "member"
      ],
      "result": {
        "id": "member_1",
        "name": "Member 1",
        "kind": "member",
        "section": "beamsection_1",
        "points": [
          [
            12.5,
            0.0,
            12.5
          ],
          [
            12.5,
            -12.5,
            12.5
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a member along given points",
      "call": "Beams.draftMember",
      "project": "solid",
      "args": [
        [
          [
            3,
            0,
            3
          ],
          [
            3,
            -10,
            3
          ]
        ]
      ],
      "result": {
        "id": "member_1",
        "name": "Member 1",
        "kind": "member",
        "section": "beamsection_1",
        "points": [
          [
            3.0,
            0.0,
            3.0
          ],
          [
            3.0,
            -10.0,
            3.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "an anchor raking back from the pile",
      "call": "Anchors.draft",
      "project": "pile",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "strand",
        "head": [
          6.0,
          -3.0
        ],
        "tail": [
          14.0,
          -9.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "an anchor head snapped onto the pile",
      "call": "Anchors.draftFromPoints",
      "project": "pile",
      "args": [
        [
          [
            6.4,
            -2
          ],
          [
            20,
            -8
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "strand",
        "head": [
          6.0,
          -2.0
        ],
        "tail": [
          20.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "an anchor head far from the pile stays in the soil",
      "call": "Anchors.draftFromPoints",
      "project": "pile",
      "args": [
        [
          [
            10,
            -2
          ],
          [
            20,
            -8
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "strand",
        "head": [
          10.0,
          -2.0
        ],
        "tail": [
          20.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "a strut from the part of a pile above the ground",
      "call": "Anchors.draftFromPoints",
      "project": "section_tall_pile",
      "args": [
        [
          [
            12.3,
            4
          ],
          [
            16,
            4
          ]
        ],
        "fixed"
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.0,
          4.0
        ],
        "tail": [
          16.0,
          4.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "a free anchor tail may be in the air",
      "call": "Anchors.draftFromPoints",
      "project": "section_tall_pile",
      "args": [
        [
          [
            12.3,
            4
          ],
          [
            16,
            4
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.0,
          4.0
        ],
        "tail": [
          16.0,
          4.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "a fixed anchor tail may be below the model",
      "call": "Anchors.draftFromPoints",
      "project": "section_tall_pile",
      "args": [
        [
          [
            12,
            4
          ],
          [
            16,
            -40
          ]
        ],
        "fixed"
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.0,
          4.0
        ],
        "tail": [
          16.0,
          -40.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "a free anchor tail below the model is refused",
      "call": "Anchors.draftFromPoints",
      "project": "section_tall_pile",
      "args": [
        [
          [
            12,
            4
          ],
          [
            16,
            -40
          ]
        ],
        "free"
      ],
      "error": "A free tail must stay inside the model domain. To put the tail outside, make the tail end fixed."
    },
    {
      "title": "a free anchor head beside the model is refused",
      "call": "Anchors.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            -4,
            3
          ],
          [
            5,
            -2
          ]
        ],
        "free",
        "free"
      ],
      "error": "A free head must stay inside the model domain. To put the head outside, make the head end fixed."
    },
    {
      "title": "an anchor tail beside the model starts fixed",
      "call": "Anchors.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            5,
            3
          ],
          [
            -4,
            1
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          5.0,
          3.0
        ],
        "tail": [
          -4.0,
          1.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "both anchor ends beside the model start fixed",
      "call": "Anchors.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            -4,
            3
          ],
          [
            -8,
            1
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          -4.0,
          3.0
        ],
        "tail": [
          -8.0,
          1.0
        ],
        "prestress": 0.0,
        "head_end": "fixed",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "a 3D anchor tail beside the model starts fixed",
      "call": "Anchors.draftFromPoints",
      "project": "solid",
      "args": [
        [
          [
            2,
            -2,
            1
          ],
          [
            -8,
            5,
            1
          ]
        ]
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor3d",
        "section": "tendon_1",
        "head": [
          2.0,
          -2.0,
          1.0
        ],
        "tail": [
          -8.0,
          5.0,
          1.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "no note for an anchor inside the model",
      "call": "Anchors.outsideNote",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            5.0,
            3.0
          ],
          "tail": [
            9.0,
            1.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": null
    },
    {
      "title": "a tail fixed outside the model is noted",
      "call": "Anchors.outsideNote",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            5.0,
            3.0
          ],
          "tail": [
            -4.0,
            1.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": "The tail of anchor anchor_1 is outside the model, so it is fixed (held in place)."
    },
    {
      "title": "a head and tail fixed outside the model are noted",
      "call": "Anchors.outsideNote",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            -4.0,
            3.0
          ],
          "tail": [
            -8.0,
            1.0
          ],
          "prestress": 0.0,
          "head_end": "fixed",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": "The head and tail of anchor anchor_1 are outside the model, so they are fixed (held in place)."
    },
    {
      "title": "an anchor raking back from a pile above the ground",
      "call": "Anchors.draft",
      "project": "section_tall_pile",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.0,
          2.25
        ],
        "tail": [
          20.0,
          -4.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "an anchor with no structure starts in the soil",
      "call": "Anchors.draft",
      "project": "section",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.5,
          -2.0
        ],
        "tail": [
          21.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "a free anchor head on no structure may be in the air",
      "call": "Anchors.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            20,
            3
          ],
          [
            25,
            -8
          ]
        ],
        "fixed"
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          20.0,
          3.0
        ],
        "tail": [
          25.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "fixed",
        "active": true
      }
    },
    {
      "title": "a fixed anchor head is not snapped onto the pile",
      "call": "Anchors.draftFromPoints",
      "project": "pile",
      "args": [
        [
          [
            6.4,
            -2
          ],
          [
            20,
            -8
          ]
        ],
        "free",
        "fixed"
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "strand",
        "head": [
          6.4,
          -2.0
        ],
        "tail": [
          20.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "fixed",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "a fixed anchor head may be in the air",
      "call": "Anchors.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            20,
            3
          ],
          [
            25,
            -8
          ]
        ],
        "free",
        "fixed"
      ],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          20.0,
          3.0
        ],
        "tail": [
          25.0,
          -8.0
        ],
        "prestress": 0.0,
        "head_end": "fixed",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "no warning for an anchor in the soil",
      "call": "Anchors.soilWarning",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            10.0,
            -2.0
          ],
          "tail": [
            20.0,
            -8.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": null
    },
    {
      "title": "a free head above the soil is warned about",
      "call": "Anchors.soilWarning",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            20.0,
            3.0
          ],
          "tail": [
            25.0,
            -8.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": "The free head of anchor anchor_1 is above the soil. Before you calculate, add soil there, move the head down, or make the head end fixed."
    },
    {
      "title": "a free head and tail above the soil are warned about",
      "call": "Anchors.soilWarning",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            20.0,
            3.0
          ],
          "tail": [
            25.0,
            2.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": "The free head and tail of anchor anchor_1 are above the soil. Before you calculate, add soil there, move them down, or make those ends fixed."
    },
    {
      "title": "no warning for ends that are fixed",
      "call": "Anchors.soilWarning",
      "project": "section",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            20.0,
            3.0
          ],
          "tail": [
            25.0,
            2.0
          ],
          "prestress": 0.0,
          "head_end": "fixed",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": null
    },
    {
      "title": "no warning for a head on a pile above the ground",
      "call": "Anchors.soilWarning",
      "project": "section_tall_pile",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            12.0,
            4.0
          ],
          "tail": [
            16.0,
            4.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": null
    },
    {
      "title": "a free tail above the soil from a pile is warned about",
      "call": "Anchors.soilWarning",
      "project": "section_tall_pile",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            12.0,
            4.0
          ],
          "tail": [
            16.0,
            4.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": "The free tail of anchor anchor_1 is above the soil. Before you calculate, add soil there, move the tail down, or make the tail end fixed."
    },
    {
      "title": "a free head with no soil yet is warned about",
      "call": "Anchors.soilWarning",
      "project": "blank",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            5.0,
            -2.0
          ],
          "tail": [
            10.0,
            -5.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": "The free head of anchor anchor_1 is joined to the soil, but there is no soil yet. Before you calculate, add soil, or make the head end fixed."
    },
    {
      "title": "a free head and tail with no soil yet are warned about",
      "call": "Anchors.soilWarning",
      "project": "blank",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            5.0,
            -2.0
          ],
          "tail": [
            10.0,
            -5.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": "The free head and tail of anchor anchor_1 are joined to the soil, but there is no soil yet. Before you calculate, add soil, or make those ends fixed."
    },
    {
      "title": "no warning for an anchor on a wall with a fixed tail",
      "call": "Anchors.soilWarning",
      "project": "solid_wall",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor3d",
          "section": "tendon_1",
          "head": [
            12.5,
            -3.125,
            12.5
          ],
          "tail": [
            21.0,
            -9.0,
            12.5
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "fixed",
          "active": true
        }
      ],
      "result": null
    },
    {
      "title": "a free 3D anchor with no soil yet is warned about",
      "call": "Anchors.soilWarning",
      "project": "solid_blank",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor3d",
          "section": "tendon_1",
          "head": [
            2.0,
            -2.0,
            1.0
          ],
          "tail": [
            8.0,
            -5.0,
            1.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": "The free head and tail of anchor anchor_1 are joined to the soil, but there is no soil yet. Before you calculate, add soil, or make those ends fixed."
    },
    {
      "title": "no warning for an anchor that is switched off",
      "call": "Anchors.soilWarning",
      "project": "blank",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            5.0,
            -2.0
          ],
          "tail": [
            10.0,
            -5.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": false
        }
      ],
      "result": null
    },
    {
      "title": "every soil has a material",
      "call": "Calculate.noMaterial",
      "project": "section",
      "args": [],
      "result": null
    },
    {
      "title": "a layer with no material yet",
      "call": "Calculate.noMaterial",
      "project": "one_without_material",
      "args": [],
      "result": "Soil_1 has no material yet: every soil needs one before the model is exported or calculated."
    },
    {
      "title": "layers with no material yet",
      "call": "Calculate.noMaterial",
      "project": "none_with_material",
      "args": [],
      "result": "Soil_1 and Soil_2 have no material yet: every soil needs one before the model is exported or calculated."
    },
    {
      "title": "an anchor on a wall",
      "call": "Anchors.draft",
      "project": "solid_wall",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor3d",
        "section": "tendon_1",
        "head": [
          12.5,
          -3.125,
          12.5
        ],
        "tail": [
          21.0,
          -9.0,
          12.5
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "an anchor on a member",
      "call": "Anchors.draft",
      "project": "solid_member",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor3d",
        "section": "tendon_1",
        "head": [
          12.5,
          -3.125,
          12.5
        ],
        "tail": [
          21.0,
          -9.0,
          12.5
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "a first anchor in a kN model",
      "call": "Anchors.draft",
      "project": "section_pile_kn",
      "args": [],
      "result": {
        "id": "anchor_1",
        "name": "Anchor 1",
        "kind": "anchor",
        "section": "tendon_1",
        "head": [
          12.5,
          -3.125
        ],
        "tail": [
          21.0,
          -9.0
        ],
        "prestress": 0.0,
        "head_end": "free",
        "tail_end": "free",
        "active": true
      }
    },
    {
      "title": "the tendon a first anchor brings, in kN",
      "call": "Anchors.sectionsFor",
      "project": "section_pile_kn",
      "args": [
        {
          "id": "anchor_1",
          "name": "Anchor 1",
          "kind": "anchor",
          "section": "tendon_1",
          "head": [
            12.5,
            -3.125
          ],
          "tail": [
            21.0,
            -9.0
          ],
          "prestress": 0.0,
          "head_end": "free",
          "tail_end": "free",
          "active": true
        }
      ],
      "result": [
        {
          "constitutive_law": "TrussConstitutiveLaw",
          "variables": {
            "YOUNG_MODULUS": 195000000.0,
            "CROSS_AREA": 0.0006,
            "DENSITY": 7.85
          },
          "tables": {},
          "id": "tendon_1",
          "name": "Anchor tendon",
          "spacing": 2.5,
          "tension_limit": 900.0,
          "compression_limit": null
        }
      ]
    },
    {
      "title": "an interface on the first pile",
      "call": "Interfaces.draft",
      "project": "pile",
      "args": [],
      "result": {
        "id": "interface_1",
        "name": "Interface 1",
        "kind": "interface",
        "section": "contact",
        "structure": "sheetpile",
        "points": null,
        "side": "both",
        "stretch": null,
        "active": true
      }
    },
    {
      "title": "an interface with no pile is a free line",
      "call": "Interfaces.draft",
      "project": "section",
      "args": [],
      "result": {
        "id": "interface_1",
        "name": "Interface 1",
        "kind": "interface",
        "section": "interfacesection_1",
        "structure": null,
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "side": "left",
        "stretch": null,
        "active": true
      }
    },
    {
      "title": "an interface on a part of the pile, snapped onto it",
      "call": "Interfaces.draft",
      "project": "pile",
      "args": [
        null,
        [
          [
            6.3,
            -2
          ],
          [
            6,
            -5
          ]
        ]
      ],
      "result": {
        "id": "interface_1",
        "name": "Interface 1",
        "kind": "interface",
        "section": "contact",
        "structure": "sheetpile",
        "points": null,
        "side": "both",
        "stretch": [
          [
            6.0,
            -2.0
          ],
          [
            6.0,
            -5.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "an interface from one end of the pile to the other is the whole pile",
      "call": "Interfaces.draft",
      "project": "pile",
      "args": [
        null,
        [
          [
            6,
            -12
          ],
          [
            6,
            0
          ]
        ]
      ],
      "result": {
        "id": "interface_1",
        "name": "Interface 1",
        "kind": "interface",
        "section": "contact",
        "structure": "sheetpile",
        "points": null,
        "side": "both",
        "stretch": null,
        "active": true
      }
    },
    {
      "title": "a From far from the pile is refused",
      "call": "Interfaces.draft",
      "project": "pile",
      "args": [
        null,
        [
          [
            7.2,
            -2
          ],
          [
            6,
            -5
          ]
        ]
      ],
      "error": "From is 1.2 m from SheetPileWall; From and To are points on the pile."
    },
    {
      "title": "From and To at one point are refused",
      "call": "Interfaces.draft",
      "project": "pile",
      "args": [
        null,
        [
          [
            6.2,
            -3
          ],
          [
            6,
            -3
          ]
        ]
      ],
      "error": "From and To are the same point on SheetPileWall; the part of the pile needs length."
    },
    {
      "title": "the contact a first interface brings",
      "call": "Interfaces.sectionsFor",
      "project": "section",
      "args": [
        {
          "id": "interface_1",
          "name": "Interface 1",
          "kind": "interface",
          "section": "interfacesection_1",
          "structure": null,
          "points": [
            [
              12.5,
              0.0
            ],
            [
              12.5,
              -12.5
            ]
          ],
          "side": "left",
          "stretch": null,
          "active": true
        }
      ],
      "result": [
        {
          "constitutive_law": "GeoIncrementalLinearElasticInterfaceLaw",
          "variables": {},
          "tables": {},
          "id": "interfacesection_1",
          "name": "Interface",
          "material": null,
          "r_inter": null,
          "virtual_thickness": 1.0,
          "permeability": "Neutral"
        }
      ]
    },
    {
      "title": "a line across the middle of the section",
      "call": "Lines.draft",
      "project": "section",
      "args": [],
      "result": {
        "id": "line_1",
        "name": "Line 1",
        "points": [
          [
            0.0,
            -12.5
          ],
          [
            25.0,
            -12.5
          ]
        ]
      }
    },
    {
      "title": "a line along points",
      "call": "Lines.draft",
      "project": "section",
      "args": [
        [
          [
            0,
            -2
          ],
          [
            5,
            -2
          ]
        ]
      ],
      "result": {
        "id": "line_1",
        "name": "Line 1",
        "points": [
          [
            0.0,
            -2.0
          ],
          [
            5.0,
            -2.0
          ]
        ]
      }
    },
    {
      "title": "a line in the solid model is refused",
      "call": "Lines.draft",
      "project": "solid",
      "args": [],
      "error": "A line is drawn in the 2D section; switch to 2D to create one."
    },
    {
      "title": "a normal load down the middle",
      "call": "NormalLoads.draft",
      "project": "section",
      "args": [],
      "result": {
        "id": "normalload_1",
        "name": "Normal load 1",
        "kind": "normal",
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "fluid_pressure_type": "Uniform",
        "pressure": 0.0,
        "active": true
      }
    },
    {
      "title": "a hydrostatic normal load takes the water level",
      "call": "NormalLoads.draft",
      "project": "section",
      "args": [
        {
          "hydrostatic": true
        }
      ],
      "result": {
        "id": "normalload_1",
        "name": "Normal load 1",
        "kind": "normal",
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "fluid_pressure_type": "Hydrostatic",
        "pressure": 0.0,
        "reference_coordinate": -1.5,
        "active": true
      }
    },
    {
      "title": "a hydrostatic normal load in a dry model has no level",
      "call": "NormalLoads.draft",
      "project": "dry",
      "args": [
        {
          "hydrostatic": true
        }
      ],
      "result": {
        "id": "normalload_1",
        "name": "Normal load 1",
        "kind": "normal",
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "fluid_pressure_type": "Hydrostatic",
        "pressure": 0.0,
        "active": true
      }
    },
    {
      "title": "a support on a face, fixed",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "face",
        {
          "face": "left"
        }
      ],
      "result": {
        "id": "displacement_1",
        "name": "Displacement 1",
        "kind": "displacement",
        "on": "face",
        "face": "left",
        "part": null,
        "points": null,
        "fixed": [
          true,
          true,
          true
        ],
        "active": true
      }
    },
    {
      "title": "a roller on the bottom",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "face",
        {
          "face": "bottom",
          "roller": true
        }
      ],
      "result": {
        "id": "displacement_1",
        "name": "Displacement 1",
        "kind": "displacement",
        "on": "face",
        "face": "bottom",
        "part": null,
        "points": null,
        "fixed": [
          false,
          true,
          false
        ],
        "active": true
      }
    },
    {
      "title": "a roller along a vertical line",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "line",
        {
          "points": [
            [
              5,
              0
            ],
            [
              5,
              -5
            ]
          ],
          "roller": true
        }
      ],
      "result": {
        "id": "displacement_1",
        "name": "Displacement 1",
        "kind": "displacement",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            5.0,
            0.0
          ],
          [
            5.0,
            -5.0
          ]
        ],
        "fixed": [
          true,
          false,
          false
        ],
        "active": true
      }
    },
    {
      "title": "a roller along a sloping line is refused",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "line",
        {
          "points": [
            [
              0,
              0
            ],
            [
              5,
              -5
            ]
          ],
          "roller": true
        }
      ],
      "error": "A roller holds the component normal to its line, and a sloping line has no x or y normal; give the components it fixes."
    },
    {
      "title": "a support point at the centre, holding y",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "point",
        {
          "fixed": [
            false,
            true,
            false
          ]
        }
      ],
      "result": {
        "id": "displacement_1",
        "name": "Displacement 1",
        "kind": "displacement",
        "on": "point",
        "face": null,
        "part": null,
        "points": [
          [
            12.5,
            -12.5
          ]
        ],
        "fixed": [
          false,
          true,
          false
        ],
        "active": true
      }
    },
    {
      "title": "a support on the whole soil is refused",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "section",
      "args": [
        "domain",
        {}
      ],
      "error": "A displacement condition on the whole soil would hold the whole model still; put it on a face, a part, a line or a point."
    },
    {
      "title": "a support line in the solid model is refused",
      "call": "BoundaryConditions.draftDisplacement",
      "project": "solid",
      "args": [
        "line",
        {}
      ],
      "error": "A displacement line is drawn in the 2D section; switch to 2D to create one, or put the condition on a face or a part."
    },
    {
      "title": "a hydrostatic pressure takes the water level",
      "call": "BoundaryConditions.draftWaterPressure",
      "project": "section",
      "args": [
        "domain",
        {}
      ],
      "result": {
        "id": "waterpressure_1",
        "name": "Water pressure 1",
        "kind": "water_pressure",
        "on": "domain",
        "face": null,
        "part": null,
        "points": null,
        "fluid_pressure_type": "Hydrostatic",
        "is_fixed": true,
        "value": 0.0,
        "reference_coordinate": -1.5,
        "x_coordinates": null,
        "y_coordinates": null,
        "z_coordinates": null,
        "pressure_tension_cut_off": 0.0,
        "active": true
      }
    },
    {
      "title": "a hydrostatic pressure with no level anywhere is refused",
      "call": "BoundaryConditions.draftWaterPressure",
      "project": "dry",
      "args": [
        "domain",
        {}
      ],
      "error": "A hydrostatic water pressure needs the level where its pressure is zero: give its reference_coordinate. For a dry model, add no water pressure condition, or a Uniform one with value 0."
    },
    {
      "title": "a uniform pressure along a line, initial",
      "call": "BoundaryConditions.draftWaterPressure",
      "project": "dry",
      "args": [
        "line",
        {
          "fluid_pressure_type": "Uniform",
          "value": -5000,
          "is_fixed": false
        }
      ],
      "result": {
        "id": "waterpressure_1",
        "name": "Water pressure 1",
        "kind": "water_pressure",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "fluid_pressure_type": "Uniform",
        "is_fixed": false,
        "value": -5000.0,
        "reference_coordinate": null,
        "x_coordinates": null,
        "y_coordinates": null,
        "z_coordinates": null,
        "pressure_tension_cut_off": 0.0,
        "active": true
      }
    },
    {
      "title": "a phreatic line on a face",
      "call": "BoundaryConditions.draftWaterPressure",
      "project": "dry",
      "args": [
        "face",
        {
          "face": "right",
          "fluid_pressure_type": "Phreatic_Multi_Line",
          "x_coordinates": [
            0,
            25
          ],
          "y_coordinates": [
            -1,
            -2
          ],
          "pressure_tension_cut_off": 100000
        }
      ],
      "result": {
        "id": "waterpressure_1",
        "name": "Water pressure 1",
        "kind": "water_pressure",
        "on": "face",
        "face": "right",
        "part": null,
        "points": null,
        "fluid_pressure_type": "Phreatic_Multi_Line",
        "is_fixed": true,
        "value": 0.0,
        "reference_coordinate": null,
        "x_coordinates": [
          0.0,
          25.0
        ],
        "y_coordinates": [
          -1.0,
          -2.0
        ],
        "z_coordinates": null,
        "pressure_tension_cut_off": 100000.0,
        "active": true
      }
    },
    {
      "title": "a water pressure point in the solid model is refused",
      "call": "BoundaryConditions.draftWaterPressure",
      "project": "solid",
      "args": [
        "point",
        {}
      ],
      "error": "A water pressure point is drawn in the 2D section; switch to 2D to create one, or put the condition on the whole soil, a face or a part."
    },
    {
      "title": "a seepage face on the right face",
      "call": "BoundaryConditions.draftSeepage",
      "project": "section",
      "args": [
        "face",
        {
          "face": "right"
        }
      ],
      "result": {
        "id": "seepage_1",
        "name": "Seepage face 1",
        "kind": "seepage",
        "on": "face",
        "face": "right",
        "part": null,
        "points": null,
        "active": true
      }
    },
    {
      "title": "a seepage line down the right side",
      "call": "BoundaryConditions.draftSeepage",
      "project": "section",
      "args": [
        "line",
        {}
      ],
      "result": {
        "id": "seepage_1",
        "name": "Seepage face 1",
        "kind": "seepage",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            25.0,
            0.0
          ],
          [
            25.0,
            -12.5
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a seepage line drawn",
      "call": "BoundaryConditions.draftSeepage",
      "project": "section",
      "args": [
        "line",
        {
          "points": [
            [
              25,
              -1
            ],
            [
              25,
              -6
            ]
          ],
          "name": "Exit"
        }
      ],
      "result": {
        "id": "seepage_1",
        "name": "Exit",
        "kind": "seepage",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            25.0,
            -1.0
          ],
          [
            25.0,
            -6.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "a seepage face on the whole soil is refused",
      "call": "BoundaryConditions.draftSeepage",
      "project": "section",
      "args": [
        "domain",
        {}
      ],
      "error": "A seepage face is on a face of the model, or on a line along the soil's outer boundary."
    },
    {
      "title": "a seepage line in the solid model is refused",
      "call": "BoundaryConditions.draftSeepage",
      "project": "solid",
      "args": [
        "line",
        {}
      ],
      "error": "A seepage line is drawn in the 2D section; switch to 2D to create one, or put the seepage face on a face."
    },
    {
      "title": "a flux on the top face",
      "call": "BoundaryConditions.draftFlux",
      "project": "section",
      "args": [
        "face",
        {
          "face": "top",
          "value": 2e-06
        }
      ],
      "result": {
        "id": "flux_1",
        "name": "Flux 1",
        "kind": "flux",
        "on": "face",
        "face": "top",
        "part": null,
        "points": null,
        "value": 2e-06,
        "active": true
      }
    },
    {
      "title": "a flux line drawn",
      "call": "BoundaryConditions.draftFlux",
      "project": "section",
      "args": [
        "line",
        {
          "points": [
            [
              0,
              0
            ],
            [
              10,
              0
            ]
          ],
          "name": "Rain",
          "value": 1e-06
        }
      ],
      "result": {
        "id": "flux_1",
        "name": "Rain",
        "kind": "flux",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            0.0,
            0.0
          ],
          [
            10.0,
            0.0
          ]
        ],
        "value": 1e-06,
        "active": true
      }
    },
    {
      "title": "a flux line down the right side",
      "call": "BoundaryConditions.draftFlux",
      "project": "section",
      "args": [
        "line",
        {}
      ],
      "result": {
        "id": "flux_1",
        "name": "Flux 1",
        "kind": "flux",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            25.0,
            0.0
          ],
          [
            25.0,
            -12.5
          ]
        ],
        "value": 0.0,
        "active": true
      }
    },
    {
      "title": "a flux on a part is refused",
      "call": "BoundaryConditions.draftFlux",
      "project": "section",
      "args": [
        "part",
        {}
      ],
      "error": "A prescribed flux is on a face of the model, or on a line in the soil."
    },
    {
      "title": "a flux line in the solid model is refused",
      "call": "BoundaryConditions.draftFlux",
      "project": "solid",
      "args": [
        "line",
        {}
      ],
      "error": "A flux line is drawn in the 2D section; switch to 2D to create one, or put the flux on a face."
    },
    {
      "title": "an impermeable line down the middle",
      "call": "BoundaryConditions.draftImpermeable",
      "project": "section",
      "args": [
        {}
      ],
      "result": {
        "id": "impermeable_1",
        "name": "Impermeable line 1",
        "kind": "impermeable",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            12.5,
            0.0
          ],
          [
            12.5,
            -12.5
          ]
        ],
        "active": true
      }
    },
    {
      "title": "an impermeable line drawn",
      "call": "BoundaryConditions.draftImpermeable",
      "project": "section",
      "args": [
        {
          "points": [
            [
              9,
              -4
            ],
            [
              9,
              -10
            ]
          ],
          "name": "Screen"
        }
      ],
      "result": {
        "id": "impermeable_1",
        "name": "Screen",
        "kind": "impermeable",
        "on": "line",
        "face": null,
        "part": null,
        "points": [
          [
            9.0,
            -4.0
          ],
          [
            9.0,
            -10.0
          ]
        ],
        "active": true
      }
    },
    {
      "title": "an impermeable line in the solid model is refused",
      "call": "BoundaryConditions.draftImpermeable",
      "project": "solid",
      "args": [
        {}
      ],
      "error": "An impermeable line is drawn in the 2D section; switch to 2D to create one."
    },
    {
      "title": "the first water line is the phreatic line",
      "call": "BoundaryConditions.draftWaterLine",
      "project": "dry",
      "args": [
        [
          [
            25,
            -2
          ],
          [
            0,
            -1
          ],
          [
            10,
            -3
          ]
        ],
        {}
      ],
      "result": {
        "id": "waterline_1",
        "name": "Phreatic line 1",
        "kind": "water_pressure",
        "on": "domain",
        "fluid_pressure_type": "Phreatic_Multi_Line",
        "is_fixed": true,
        "x_coordinates": [
          0.0,
          10.0,
          25.0
        ],
        "y_coordinates": [
          -1.0,
          -3.0,
          -2.0
        ],
        "active": true
      }
    },
    {
      "title": "the next water line is a head line",
      "call": "BoundaryConditions.draftWaterLine",
      "project": "lined",
      "args": [
        [
          [
            0,
            2
          ],
          [
            25,
            4
          ]
        ],
        {
          "name": "Aquifer"
        }
      ],
      "result": {
        "id": "waterline_2",
        "name": "Aquifer",
        "kind": "water_pressure",
        "on": "domain",
        "fluid_pressure_type": "Head_Line",
        "is_fixed": true,
        "x_coordinates": [
          0.0,
          25.0
        ],
        "y_coordinates": [
          2.0,
          4.0
        ],
        "active": true
      }
    },
    {
      "title": "a water line with two levels at one x is refused",
      "call": "BoundaryConditions.draftWaterLine",
      "project": "dry",
      "args": [
        [
          [
            5,
            -1
          ],
          [
            5,
            -3
          ]
        ],
        {}
      ],
      "error": "A water line has one level at each x: give its points different x coordinates."
    },
    {
      "title": "a water line of one point is refused",
      "call": "BoundaryConditions.draftWaterLine",
      "project": "dry",
      "args": [
        [
          [
            5,
            -1
          ]
        ],
        {}
      ],
      "error": "A water line needs two points or more."
    },
    {
      "title": "the standard supports, with ids no condition has",
      "call": "BoundaryConditions.standardConditions",
      "project": "section",
      "args": [],
      "result": [
        {
          "id": "fixed_bottom_1",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left_1",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right_1",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front_1",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back_1",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        }
      ]
    },
    {
      "title": "the standard supports of a project with none",
      "call": "BoundaryConditions.standardConditions",
      "project": "dry",
      "args": [],
      "result": [
        {
          "id": "fixed_bottom",
          "name": "Fixed bottom",
          "kind": "displacement",
          "on": "face",
          "face": "bottom",
          "part": null,
          "points": null,
          "fixed": [
            true,
            true,
            true
          ],
          "active": true
        },
        {
          "id": "roller_left",
          "name": "Roller left",
          "kind": "displacement",
          "on": "face",
          "face": "left",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_right",
          "name": "Roller right",
          "kind": "displacement",
          "on": "face",
          "face": "right",
          "part": null,
          "points": null,
          "fixed": [
            true,
            false,
            false
          ],
          "active": true
        },
        {
          "id": "roller_front",
          "name": "Roller front",
          "kind": "displacement",
          "on": "face",
          "face": "front",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        },
        {
          "id": "roller_back",
          "name": "Roller back",
          "kind": "displacement",
          "on": "face",
          "face": "back",
          "part": null,
          "points": null,
          "fixed": [
            false,
            false,
            true
          ],
          "active": true
        }
      ]
    },
    {
      "title": "a point load",
      "call": "Loads.draftPoint",
      "project": "section",
      "args": [
        [
          5,
          0
        ]
      ],
      "result": {
        "id": "load_1",
        "name": "PointLoad_1",
        "kind": "point",
        "x": 5.0,
        "y": 0.0,
        "thickness": 0.25,
        "components": [
          0.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    },
    {
      "title": "a point load in kN",
      "call": "Loads.draftPoint",
      "project": "section_kn",
      "args": [
        [
          5,
          0
        ]
      ],
      "result": {
        "id": "load_1",
        "name": "PointLoad_1",
        "kind": "point",
        "x": 5.0,
        "y": 0.0,
        "thickness": 0.25,
        "components": [
          0.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    },
    {
      "title": "a point load on the head of a pile above the ground",
      "call": "Loads.draftPoint",
      "project": "section_tall_pile",
      "args": [
        [
          12,
          5
        ]
      ],
      "result": {
        "id": "load_1",
        "name": "PointLoad_1",
        "kind": "point",
        "x": 12.0,
        "y": 5.0,
        "thickness": 0.25,
        "components": [
          0.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    },
    {
      "title": "a point load picked beside a pile above the ground snaps onto it",
      "call": "Loads.draftPoint",
      "project": "section_tall_pile",
      "args": [
        [
          12.4,
          4.8
        ]
      ],
      "result": {
        "id": "load_1",
        "name": "PointLoad_1",
        "kind": "point",
        "x": 12.0,
        "y": 4.8,
        "thickness": 0.25,
        "components": [
          0.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    },
    {
      "title": "a point load in the air, off any pile, is refused",
      "call": "Loads.draftPoint",
      "project": "section_tall_pile",
      "args": [
        [
          20,
          5
        ]
      ],
      "error": "The point-load coordinate must stay inside the model domain, or be on a sheet pile."
    },
    {
      "title": "a point load in the solid model is refused",
      "call": "Loads.draftPoint",
      "project": "solid",
      "args": [
        [
          5,
          0
        ]
      ],
      "error": "A 2D point load needs one finite x-y coordinate."
    },
    {
      "title": "a line load picked right to left",
      "call": "Loads.draftFromPoints",
      "project": "section",
      "args": [
        [
          [
            8,
            0
          ],
          [
            2,
            0
          ]
        ]
      ],
      "result": {
        "id": "load_1",
        "name": "LineLoad_1",
        "kind": "line",
        "x0": 2.0,
        "x1": 8.0,
        "y": 0.0,
        "thickness": 0.15,
        "components": [
          0.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    },
    {
      "title": "a surface load in the middle of the site",
      "call": "Loads.draftSurface",
      "project": "solid",
      "args": [],
      "result": {
        "id": "load_1",
        "name": "SurfaceLoad_1",
        "kind": "surface",
        "x0": 10.0,
        "x1": 15.0,
        "z0": 10.0,
        "z1": 15.0,
        "y": 0.0,
        "thickness": 0.15,
        "components": [
          0.0,
          -20000.0,
          0.0
        ],
        "distribution": "Uniform",
        "active": true
      }
    }
  ]
};
