apiVersion: v1
kind: ConfigMap
metadata:
  name: jupyterhub-profile-list
  namespace: ${var.jupyterNamespace || environment.namespace}
  labels:
    app: jupyterhub
    component: hub
data:
  profile-list.json: |
    {
      "version": 1,
      "profiles": [
        {
          "display_name": "TEEHR Project",
          "default": true,
          "description": "Choose this profile for work related to the TEEHR Project.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge"
                    }
                  },
                  "default": true
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "TEEHR",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "TEEHR"
            }
          }
        },
        {
          "display_name": "Multi-model Mosaic Project (MMM)",
          "default": false,
          "description": "Choose this profile for work related to the Multi-model Mosaic Project.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-mmm"
                    }
                  },
                  "default": true
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-mmm"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-mmm"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-mmm"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-mmm"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-mmm"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-mmm"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "MMM",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "MMM"
            }
          }
        },
        {
          "display_name": "Testbed Project (Testbed)",
          "default": false,
          "description": "Choose this profile for work related to the Testbed Project.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-testbed"
                    }
                  },
                  "default": true
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-testbed"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-testbed"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-testbed"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-testbed"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-testbed"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-testbed"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "Testbed",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "Testbed"
            }
          }
        },
        {
          "display_name": "Reservoir Operations Project (ResOps)",
          "default": false,
          "description": "Choose this profile for work related to the Reservoir Operations Project.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-resops"
                    }
                  },
                  "default": true
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-resops"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-resops"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-resops"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-resops"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-resops"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-resops"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "ResOps",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "ResOps"
            }
          }
        },
        {
          "display_name": "Cloud Operations and FIRO Projects (FIRO)",
          "default": false,
          "description": "Choose this profile for work related to the Cloud Operations and FIRO Projects.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "hefs-v0-3-0": {
                  "display_name": "HEFS-FEWS v0.3.x - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${var.remoteCluster.ecrRegistry}/hefs-fews-hub:v0.3.3",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    }
                  },
                  "default": true
                },
                "hefs-latest": {
                  "display_name": "HEFS-FEWS Bleeding Edge - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${var.remoteCluster.ecrRegistry}/hefs-fews-hub:dev",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    },
                    "image_pull_policy": "Always"
                  }
                },
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    }
                  }
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-firo"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-firo"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-firo"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-firo"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "FIRO",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "FIRO"
            }
          }
        },
        {
          "display_name": "Flash Flood Forecast Projects (FFF)",
          "default": false,
          "description": "Choose this profile for work related to the Flash Flood Forecast Project.",
          "profile_options": {
            "image": {
              "display_name": "Image",
              "choices": {
                "current-tag-xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - XL (4 cores, 16 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-fff"
                    }
                  },
                  "default": true
                },
                "current-tag-4xlarge": {
                  "display_name": "Version ${var.stableTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-stable.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-fff"
                    }
                  }
                },
                "previous-tag-xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-fff"
                    }
                  }
                },
                "previous-tag-4xlarge": {
                  "display_name": "Version ${var.previousTeehrVersion} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-previous.outputs.deploymentImageId}",
                    "mem_limit": "128G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 16,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-fff"
                    }
                  }
                },
                "dev-xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-fff"
                    }
                  }
                },
                "dev-4xlarge": {
                  "display_name": "Bleeding Edge ${slice(var.devTeehrVersion, 0, 6)} - 4XL (16 cores, 128 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-driver-image-edge.outputs.deploymentImageId}",
                    "mem_limit": "127G",
                    "mem_guarantee": "76G",
                    "cpu_limit": 15.5,
                    "cpu_guarantee": 12,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-4xlarge-fff"
                    }
                  }
                },
                "v1-xlarge": {
                  "display_name": "TEEHR v1 (preview) - XL (4 cores, 32 GB memory)",
                  "kubespawner_override": {
                    "image": "${actions.build.teehr-jupyter-v1-image.outputs.deploymentImageId}",
                    "mem_limit": "32G",
                    "mem_guarantee": "19G",
                    "cpu_limit": 4,
                    "cpu_guarantee": 3,
                    "node_selector": {
                      "teehr-hub/nodegroup-name": "nb-r5-xlarge-fff"
                    },
                    "automount_service_account_token": false,
                    "environment": {
                      "TEEHR_PROJECT_ID": "FFF",
                      "TEEHR_API_URL": "http://teehr-control-plane:8000"
                    }
                  }
                }
              }
            }
          },
          "kubespawner_override": {
            "environment": {
              "TEEHR_PROJECT_ID": "FFF"
            }
          }
        }
      ]
    }
