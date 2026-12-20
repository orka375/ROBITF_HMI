(function(global){
    'use strict';
    const root='UserControl/Execution/';
    global.RobitfExecutionCatalog=Object.freeze({
        SKILL:Object.freeze({url:root+'Skills/UC_Skill.usercontrol'}),
        CHANGE_TOOL:Object.freeze({url:root+'Skills/UC_ChangeTool.usercontrol',schema:'CHANGE_TOOL'}),
        DETECT_COLOR:Object.freeze({url:root+'Skills/UC_DetectColor.usercontrol',schema:'DETECT_COLOR'}),
        DROP_AT:Object.freeze({url:root+'Skills/UC_DropAt.usercontrol',schema:'DROP_AT'}),
        FIND_OBJECT_Z:Object.freeze({url:root+'Skills/UC_FindObjectZ.usercontrol',schema:'FIND_OBJECT_Z'}),
        LANDMARK:Object.freeze({url:root+'Skills/UC_Landmark.usercontrol',schema:'LANDMARK'}),
        PICK_AT:Object.freeze({url:root+'Skills/UC_PickAt.usercontrol',schema:'PICK_AT'}),
        PICK_PLACE:Object.freeze({url:root+'Skills/UC_PickPlace.usercontrol',schema:'PICK_PLACE'}),
        PLACE_AT:Object.freeze({url:root+'Skills/UC_PlaceAt.usercontrol',schema:'PLACE_AT'}),
        PRESS_BUTTON:Object.freeze({url:root+'Skills/UC_PressButton.usercontrol',schema:'PRESS_BUTTON'}),
        UNSTACK:Object.freeze({url:root+'Skills/UC_Unstack.usercontrol',schema:'UNSTACK'}),
        PROCEDURE:Object.freeze({url:root+'Procedures/UC_Procedure.usercontrol'}),
        PROCESS:Object.freeze({url:root+'Processes/UC_Process.usercontrol'})
    });
})(window);
