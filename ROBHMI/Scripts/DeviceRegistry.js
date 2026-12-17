(function(global){
    'use strict';
    // Application-specific registration. Map these exact symbol names on the HMI server.
    // MAIN.UR_ALPHA is declared in the V2 Application. No selection or PLC write at startup.
    const root='ADS.PLC1.MAIN.UR_ALPHA';
    global.RobitfDeviceManager.register({
        key:'UR_ALPHA',label:'UR Alpha',type:'ROBOT',path:root,expectedId:100,
        features:[
            {type:'UNITCOMMUNICATION',path:root+'.UR_COMM',label:'UR communication'},
            {type:'MOTIONMANAGER',path:root+'.MOTION',label:'Motion management'},
            {type:'ROBOTSAFETY',path:root+'.SAFETY',label:'Robot safety'},
            {type:'POINTMANAGER',path:root+'.PM',label:'Point management'},
            {type:'JOG',path:root+'.JOG',label:'Jog',jogHoldEnabled:false}
        ]
    });
})(window);
