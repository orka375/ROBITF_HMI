/* Field descriptions reference the actual PLC DUTs, never inferred symbols. */
(function (global) {
    'use strict';
    const frames=['BRF','WRF','TRF','CRF'].map((name,value)=>({name,value}));
    const directions=['Zplus','Zminus','Xplus','Xminus','Yplus','Yminus'].map((name,value)=>({name,value}));
    const pose=(prefix,group,visibleWhen)=>['x','y','z','roll','pitch','yaw'].map((axis,i)=>({
        path:prefix+'.'+axis,label:['X','Y','Z','Rx','Ry','Rz'][i],kind:'number',unit:i<3?'mm':'rad',
        min:i<3?-1e6:-1e4,max:i<3?1e6:1e4,group,visibleWhen
    }));
    const explicit={path:'bUseExplicitTarget',equals:true};
    const schemas={
        PICK_AT:{
            label:'PickAt parameters',plcType:'COMMON.ST_ManipulationParameters',
            fields:[
                {path:'bUseExplicitTarget',label:'Explicit target',kind:'boolean',group:'Target'},
                {path:'sTargetPoint',label:'Point name',kind:'string',maxLength:80,group:'Target',visibleWhen:{path:'bUseExplicitTarget',equals:false}},
                {path:'stTarget.ref_frame',label:'Reference frame',kind:'enum',options:frames,group:'Explicit target',visibleWhen:explicit},
                ...pose('stTarget.pose','Explicit target',explicit),
                ...pose('stOffset','Offset'),
                {path:'eApproachDirection',label:'Approach direction',kind:'enum',options:directions,group:'Motion'},
                {path:'fApproachDistance',label:'Approach distance',kind:'number',unit:'mm',min:0,max:1e6,group:'Motion'},
                {path:'fFastVelocity',label:'Fast velocity',kind:'number',unit:'mm/s',min:0,max:1e6,exclusiveMin:true,group:'Motion'},
                {path:'fSlowVelocity',label:'Slow velocity',kind:'number',unit:'mm/s',min:0,max:1e6,exclusiveMin:true,group:'Motion'},
                {path:'fAcceleration',label:'Acceleration',kind:'number',unit:'mm/s²',min:0,max:1e6,exclusiveMin:true,group:'Motion'},
                {path:'fApproachJointVelocity',label:'Joint approach velocity',kind:'number',unit:'rad/s',min:0,max:1e6,group:'Joint approach',help:'0 uses the commissioned device default.'},
                {path:'fApproachJointAcceleration',label:'Joint approach acceleration',kind:'number',unit:'rad/s²',min:0,max:1e6,group:'Joint approach',help:'0 uses the commissioned device default.'},
                {path:'tStepTimeout',label:'Step timeout',kind:'time',unit:'s',min:0,max:4294967.295,exclusiveMin:true,group:'Timing'}
            ],
            validate(values){
                if(!values.bUseExplicitTarget&&!values.sTargetPoint.trim())throw Error('Enter a target point name.');
                if(values.bUseExplicitTarget&&values['stTarget.ref_frame']!==0)throw Error('PickAt requires an explicit target in BRF.');
                if(values.fSlowVelocity>values.fFastVelocity)throw Error('Slow velocity must not exceed fast velocity.');
            }
        }
    };
    // Shared fields follow ST_ManipulationParameters; only fields consumed by each FB are exposed.
    const number=(path,label,group,min=0,max=1e6,unit='',exclusiveMin=false)=>({path,label,kind:'number',group,min,max,unit,exclusiveMin});
    const text=(path,label,group,maxLength=80,visibleWhen)=>({path,label,kind:'string',group,maxLength,visibleWhen});
    const bool=(path,label,group)=>({path,label,kind:'boolean',group});
    const time=(path,label,exclusiveMin=true)=>({path,label,kind:'time',unit:'s',group:'Timing',min:0,max:4294967.295,exclusiveMin});
    const integer=(path,label,group,min,max)=>({...number(path,label,group,min,max),integer:true});
    const manipulation=(label,extra=[],validate)=>({label:label+' parameters',plcType:'COMMON.ST_ManipulationParameters',
        fields:[...schemas.PICK_AT.fields,...extra],validate(v){schemas.PICK_AT.validate(v);if(validate)validate(v);}});
    schemas.DROP_AT=manipulation('DropAt');
    schemas.PLACE_AT=manipulation('PlaceAt');
    schemas.DETECT_COLOR={label:'DetectColor parameters',plcType:'COMMON.ST_ManipulationParameters',fields:[
        integer('nScene','Scene','Camera',0,32767),time('tStepTimeout','Step timeout')
    ]};
    const second={path:'bUseExplicitSecond',equals:true};
    schemas.PICK_PLACE=manipulation('PickPlace',[
        bool('bUseExplicitSecond','Explicit second target','Second target'),
        text('sSecondPoint','Second point name','Second target',80,{path:'bUseExplicitSecond',equals:false}),
        {path:'stSecondTarget.ref_frame',label:'Reference frame',kind:'enum',options:frames,group:'Explicit second target',visibleWhen:second},
        ...pose('stSecondTarget.pose','Explicit second target',second),...pose('stSecondOffset','Second offset'),
        {path:'eSecondApproachDirection',label:'Second approach direction',kind:'enum',options:directions,group:'Second motion'},
        number('fSecondApproachDistance','Second approach distance','Second motion',0,1e6,'mm'),
        bool('bUseMiddle','Use middle point','Middle point'),
        text('sMiddlePoint','Middle point name','Middle point',80,{path:'bUseMiddle',equals:true})
    ],v=>{
        if(!v.bUseExplicitSecond&&!v.sSecondPoint.trim())throw Error('Enter a second point name.');
        if(v.bUseExplicitSecond&&v['stSecondTarget.ref_frame']!==0)throw Error('Second target must use BRF.');
        if(v.bUseMiddle&&!v.sMiddlePoint.trim())throw Error('Enter a middle point name.');
    });
    schemas.PRESS_BUTTON=manipulation('PressButton',[
        bool('bRequirePressFeedback','Require press feedback','Press feedback'),bool('bReturnHome','Return home','Home'),
        text('sHomePoint','Home point name','Home',80,{path:'bReturnHome',equals:true})
    ],v=>{if(v.bReturnHome&&!v.sHomePoint.trim())throw Error('Enter a home point name.');});
    const searchFields=[integer('nSensorToolId','Sensor tool ID','Search',1,4294967295),
        {path:'eSearchDirection',label:'Search direction',kind:'enum',options:directions,group:'Search'},
        number('fSearchDistance','Search distance','Search',0,1e6,'mm',true),
        number('fSensorOffset','Sensor offset','Search',-1e6,1e6,'mm'),
        number('fRetractVelocity','Retract velocity','Search',0,1e6,'mm/s',true)];
    const searchValidation=v=>{if(v.fRetractVelocity>v.fFastVelocity)throw Error('Retract velocity must not exceed fast velocity.');};
    schemas.FIND_OBJECT_Z=manipulation('FindObjectZ',searchFields,searchValidation);
    schemas.UNSTACK=manipulation('Unstack',[...searchFields,text('sSavePointName','Save point name','Search')],v=>{
        searchValidation(v);if(v.eSearchDirection!==0)throw Error('Unstack requires search direction Zplus.');
        if(!v.sSavePointName.trim())throw Error('Enter a save point name.');
    });
    // These FBs expose individual VAR_INPUT members, not a writable Param structure.
    schemas.CHANGE_TOOL={label:'ChangeTool parameters',plcType:'EXECUTION.FB_E4_ChangeTool',storage:'members',fields:[
        text('sSafePoint','Safe point','Points'),text('sApproachPoint','Approach point','Points'),
        text('sChangePoint','Change point','Points'),
        integer('nTargetToolId','Target tool ID','Tool',1,4294967295),
        number('fRobotVelocity','Robot velocity','Robot motion',0,Number.MAX_VALUE,'rad/s',true),
        number('fRobotAcceleration','Robot acceleration','Robot motion',0,Number.MAX_VALUE,'rad/s²',true),
        time('tStepTimeout','Step timeout')
    ],validate(v){for(const k of ['sSafePoint','sApproachPoint','sChangePoint'])if(!v[k].trim())throw Error('Enter all tool change point names.');}};
    const approach={path:'bApproachAfterMeasurement',equals:true};
    schemas.LANDMARK={label:'Landmark parameters',plcType:'EXECUTION.FB_E4_Landmark',storage:'members',fields:[
        text('sPhotoPoint','Photo point','Camera'),integer('nScene','Scene','Camera',0,32767),
        number('fJointVelocity','Joint velocity','Motion',0,Number.MAX_VALUE,'rad/s',true),
        number('fJointAcceleration','Joint acceleration','Motion',0,Number.MAX_VALUE,'rad/s²',true),
        time('tStepTimeout','Step timeout'),...pose('stFlangeCamera','Flange to camera'),...pose('stQRToCRF','QR to CRF'),
        number('fCameraDistanceMm','Camera distance','Measurement',0,Number.MAX_VALUE,'mm',true),
        number('fMinPlaneDistanceMm','Minimum plane distance','Measurement',0,Number.MAX_VALUE,'mm',true),
        number('fMaxPlaneDistanceMm','Maximum plane distance','Measurement',0,Number.MAX_VALUE,'mm',true),
        number('fMaxOpticalTiltDeg','Maximum optical tilt','Measurement',0,15,'°',true),
        time('tSettleTime','Settle time',false),text('sExpectedCode','Expected code','Measurement',255),
        bool('bApproachAfterMeasurement','Approach after measurement','Final approach'),
        ...[number('fTargetHeightMm','Target height','Final approach',0,Number.MAX_VALUE,'mm',true),
            number('fLinearVelocity','Linear velocity','Final approach',0,Number.MAX_VALUE,'mm/s',true),
            number('fLinearAcceleration','Linear acceleration','Final approach',0,Number.MAX_VALUE,'mm/s²',true)
        ].map(f=>({...f,visibleWhen:approach}))
    ],validate(v){
        if(!v.sPhotoPoint.trim())throw Error('Enter a photo point name.');
        if(v.fMaxPlaneDistanceMm<=v.fMinPlaneDistanceMm)throw Error('Maximum plane distance must exceed minimum plane distance.');
    }};
    function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
    global.RobitfSkillParameterSchemas=freeze(schemas);
})(window);
