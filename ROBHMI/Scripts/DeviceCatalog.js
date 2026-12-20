(function(global){
    "use strict";
    global.RobitfDeviceCatalog = Object.freeze({
    "FEATURE": {"url":"UserControl/Features/UC_Feature.usercontrol","parameters":["FEATURE_S"],"group":"Features"},
    "DEVICE": {
        "url": "UserControl/Devices/UC_Device.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S"
        ],
        "group": "Devices"
    },
    "TOOL": {
        "url": "UserControl/Devices/Tool/UC_Tool.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "TOOL_S",
            "TOOL_C",
            "TOOL_DRAFT",
            "TOOL_DRAFT_COMPONENT_ID"
        ],
        "group": "Devices"
    },
    "GRIPPER": {
        "url": "UserControl/Devices/Tool/UC_Gripper.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "TOOL_S",
            "TOOL_C",
            "TOOL_DRAFT",
            "TOOL_DRAFT_COMPONENT_ID",
            "GRIPPER_S",
            "GRIPPER_C"
        ],
        "group": "Devices"
    },
    "MOTIONDEVICE": {
        "url": "UserControl/Devices/Motion/UC_MotionDevice.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "MOTIONDEVICE_S",
            "MOTIONDEVICE_C",
            "MOTION_DRAFT",
            "MOTION_DRAFT_COMPONENT_ID",
            "MOTION_POINT_NAME"
        ],
        "group": "Devices"
    },
    "AXIS": {
        "url": "UserControl/Devices/Motion/UC_Axis.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "MOTIONDEVICE_S",
            "MOTIONDEVICE_C",
            "MOTION_DRAFT",
            "MOTION_DRAFT_COMPONENT_ID",
            "MOTION_POINT_NAME",
            "AXIS_S",
            "AXIS_C",
            "AXIS_DRAFT",
            "AXIS_DRAFT_COMPONENT_ID"
        ],
        "group": "Devices"
    },
    "ROBOT": {
        "url": "UserControl/Devices/Motion/UC_Robot.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "MOTIONDEVICE_S",
            "MOTIONDEVICE_C",
            "MOTION_DRAFT",
            "MOTION_DRAFT_COMPONENT_ID",
            "MOTION_POINT_NAME"
        ],
        "group": "Devices"
    },
    "MANIPULATOR": {
        "url": "UserControl/Devices/Motion/UC_Manipulator.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "MOTIONDEVICE_S",
            "MOTIONDEVICE_C",
            "MOTION_DRAFT",
            "MOTION_DRAFT_COMPONENT_ID",
            "MOTION_POINT_NAME",
            "MANIPULATOR_S",
            "MANIPULATOR_C"
        ],
        "group": "Devices"
    },
    "CAMERA": {
        "url": "UserControl/Devices/Camera/UC_Camera.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_C",
            "MESSENGER_S",
            "COMPONENT_PATH",
            "DIAGNOSTIC_INDEX",
            "EXECUTION_ID",
            "DEVICE_S",
            "CAMERA_S",
            "CAMERA_C",
            "CAMERA_DRAFT",
            "CAMERA_DRAFT_COMPONENT_ID"
        ],
        "group": "Devices"
    },
    "PALLETMANAGER": {
        "url": "UserControl/Features/Points/UC_PalletManager.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_PATH",
            "FEATURE_S",
            "PALLETMANAGER_S",
            "PALLETMANAGER_C",
            "PALLETMANAGER_DRAFT",
            "PALLETMANAGER_DRAFT_COMPONENT_ID"
        ],
        "group": "Features"
    },
    "POINTMANAGER": {
        "url": "UserControl/Features/Points/UC_PointManager.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_PATH",
            "FEATURE_S",
            "POINTMANAGER_S",
            "POINTMANAGER_C",
            "POINTMANAGER_DRAFT",
            "POINTMANAGER_DRAFT_COMPONENT_ID",
            "CONTEXT_GENERATION"
        ],
        "group": "Features"
    },
    "UNITCOMMUNICATION": {
        "url": "UserControl/Features/Communication/UC_UnitCommunication.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_PATH",
            "FEATURE_S",
            "COMMUNICATION_S",
            "COMMUNICATION_C",
            "UNITCOMMUNICATION_S",
            "UNITCOMMUNICATION_C"
        ],
        "group": "Features"
    },
    "COMMUNICATION": {
        "url": "UserControl/Features/Communication/UC_Communication.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_PATH",
            "FEATURE_S",
            "COMMUNICATION_S",
            "COMMUNICATION_C"
        ],
        "group": "Features"
    },
    "MOTIONMANAGER": {
        "url": "UserControl/Features/Motion/UC_MotionManager.usercontrol",
        "parameters": [
            "FEATURE_S",
            "MOTIONMANAGER_S"
        ],
        "group": "Features"
    },
    "ROBOTSAFETY": {
        "url": "UserControl/Features/Safety/UC_RobotSafety.usercontrol",
        "parameters": [
            "FEATURE_S",
            "ROBOTSAFETY_S"
        ],
        "group": "Features"
    },
    "JOG": {
        "url": "UserControl/Features/Jog/UC_Jog.usercontrol",
        "parameters": [
            "COMPONENT_S",
            "COMPONENT_PATH",
            "FEATURE_S",
            "JOG_S",
            "JOG_C",
            "JOG_HOLD_ENABLED"
        ],
        "group": "Features"
    }
});
})(window);
