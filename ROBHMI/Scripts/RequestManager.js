(function (global) {
    'use strict';

    const flags = ['bStart', 'bStop', 'bReset', 'bRecover', 'bAcknowledge'];
    const permissions = {
        bStart: 'bCanStart',
        bStop: 'bCanStop',
        bReset: 'bCanReset',
        bRecover: 'bCanRecover'
    };
    const busy = new Set();
    const pendingMailbox = new Map();
    let lastIssuedId = 0;

    function uint(value, max) {
        return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;
    }

    function nextRequestId(...observed) {
        const known = observed.filter(value => uint(value, 0xffffffff));
        // The library requires strictly increasing non-zero UDINTs. Include the
        // persisted mailbox/receipt IDs as well as the last local allocation.
        const id = Math.max(Math.floor(Date.now() / 1000), lastIssuedId + 1,
            ...known.map(value => value + 1));
        if (!uint(id, 0xffffffff) || id === 0) {
            throw new Error('Request ID range exhausted; PLC/HMI coordination required.');
        }
        lastIssuedId = id;
        return id;
    }

    function read(expression) {
        return new Promise((resolve, reject) => {
            TcHmi.Symbol.readEx2(expression, data => {
                if (!data || data.error !== TcHmi.Errors.NONE || data.value == null) {
                    reject(new Error('Cannot read PLC symbol.'));
                } else {
                    resolve(data.value);
                }
            });
        });
    }

    function write(expression, value) {
        return new Promise((resolve, reject) => {
            TcHmi.Symbol.writeEx(expression, value, data => {
                if (!data || data.error !== TcHmi.Errors.NONE) {
                    const reasons = [];
                    const describe = detail => {
                        if (!detail) return;
                        if (detail.reason) reasons.push(detail.reason);
                        (detail.errors || []).forEach(describe);
                    };
                    describe(data && data.details);
                    const reason = reasons.join('; ');
                    console.error('PLC write error:', data && data.error, reason);
                    reject(new Error('PLC write failed or outcome unknown (code ' + (data && data.error) + ')' +
                        (reason ? ': ' + reason : '') + '. Check the receipt before retrying.'));
                } else {
                    resolve();
                }
            });
        });
    }

    function report(owner, text) {
        try {
            const element = owner && owner.getElement();
            const selector = '[id$="ComponentCommandGrid"], [id$="DeviceGrid"], [id$="FeatureGrid"]';
            const grid = element && element.closest(selector);
            const field = grid && grid.find('[id$="ComponentCommandFeedback"], [id$="DeviceCommandFeedback"], [id$="FeatureCommandFeedback"]').filter(function () {
                return global.jQuery ? global.jQuery(this).closest(selector)[0] === grid[0]
                    : this.closest(selector) === grid[0];
            });
            const control = field && field.length ? TcHmi.Controls.get(field.attr('id')) : null;
            if (control) {
                control.setText(text);
                return;
            }
        } catch (error) {
            console.error('Request feedback:', error);
        }
        console.info('Component command:', text);
    }

    function identity(status) {
        return status && status.stStatus && status.stStatus.stIdentity
            ? status.stStatus.stIdentity.nComponentId : undefined;
    }

    function componentSymbols(path) {
        // Only accept a concrete mapped ADS FB instance prefix. In particular,
        // never issue a delayed write via an HMI_SelectedUnit alias.
        if (typeof path !== 'string' || !/^ADS\.[A-Za-z0-9_]+\.[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?(?:\.[A-Za-z_][A-Za-z0-9_]*(?:\[\d+\])?)*$/.test(path)) {
            throw new Error('No concrete component symbol path configured.');
        }
        return {
            status: '%s%' + path + '.HMI_COMPONENT_S%/s%',
            control: '%s%' + path + '.HMI_COMPONENT_C%/s%'
        };
    }

    async function checkPending(path) {
        const prior = pendingMailbox.get(path);
        if (!prior) return;
        const value = await read(prior.symbol);
        if (!prior.flags.every(key => typeof value[key] === 'boolean') ||
            prior.flags.some(key => value[key])) {
            throw new Error('Previous PLC command mailbox is still busy; check feedback.');
        }
        pendingMailbox.delete(path);
    }

    function stillAttached(owner) {
        const element = owner && owner.getElement();
        return !!(element && element[0] && document.documentElement.contains(element[0]) &&
            (!global.RobitfDeviceManager || global.RobitfDeviceManager.guardOwner(owner)));
    }

    async function publish(path, symbol, value, commandFlags) {
        pendingMailbox.set(path, {symbol, flags: commandFlags});
        await write(symbol, value);
    }

    async function component(owner, currentPath, currentStatus, currentExecution, currentIndex, flag) {
        let path;
        let acquired = false;
        try {
            if (!flags.includes(flag) || flag === 'bAcknowledge') throw new Error('Use the diagnostics acknowledgement interface.');
            path = currentPath();
            const symbols = componentSymbols(path);
            const selected = currentStatus();
            const componentId = identity(selected);
            if (!uint(componentId, 0xffffffff) || componentId === 0) {
                throw new Error('Component identity unavailable.');
            }
            const executionId = currentExecution();
            const diagnosticIndex = flag === 'bAcknowledge' ? currentIndex() : 0;
            if (!uint(executionId, 0xffffffff)) throw new Error('Invalid execution ID.');
            if (!uint(diagnosticIndex, 0xffff) || (flag === 'bAcknowledge' && diagnosticIndex === 0)) {
                throw new Error('Select a diagnostic to acknowledge.');
            }
            if (busy.has(path)) throw new Error('Another command is being submitted for this component.');
            busy.add(path);
            acquired = true;
            report(owner, 'Checking component...');
            await checkPending(path);

            const [status, mailbox] = await Promise.all([read(symbols.status), read(symbols.control)]);
            if (identity(status) !== componentId || currentPath() !== path ||
                identity(currentStatus()) !== componentId || currentExecution() !== executionId ||
                (flag === 'bAcknowledge' && currentIndex() !== diagnosticIndex)) {
                throw new Error('Component selection changed; command not sent.');
            }
            if (status.bControlEnabled !== true || (permissions[flag] && status[permissions[flag]] !== true)) {
                throw new Error('Command is not currently permitted by the PLC.');
            }
            if (flag === 'bAcknowledge' && (!uint(status.stStatus.nDiagnosticCount, 0xffff) ||
                diagnosticIndex > status.stStatus.nDiagnosticCount)) {
                throw new Error('Diagnostic no longer available.');
            }
            if (!uint(mailbox.nRequestId, 0xffffffff) || !flags.every(key => typeof mailbox[key] === 'boolean')) {
                throw new Error('Invalid V2 command mailbox.');
            }
            if (flags.some(key => mailbox[key])) {
                throw new Error('PLC command mailbox is busy. Check status before retrying.');
            }

            // All fields of ST_HMI_COMPONENT_C are written together; only one
            // command flag is true. The PLC consumes and clears the flags.
            const requestId = flag === 'bAcknowledge' ? mailbox.nRequestId : nextRequestId(
                mailbox.nRequestId,
                status.stLastReceipt && status.stLastReceipt.nRequestId,
                status.stLastResult && status.stLastResult.nRequestId,
                status.stStatus.nActiveRequestId
            );
            const payload = {
                nRequestId: requestId,
                nExecutionId: executionId,
                bStart: flag === 'bStart',
                bStop: flag === 'bStop',
                bReset: flag === 'bReset',
                bRecover: flag === 'bRecover',
                bAcknowledge: flag === 'bAcknowledge',
                nDiagnosticIndex: diagnosticIndex
            };
            if (!stillAttached(owner)) throw new Error('Command control is no longer attached.');
            await publish(path, symbols.control, payload, flags);
            if (currentPath() === path) {
                report(owner, flag === 'bAcknowledge'
                    ? 'Acknowledgement sent; check PLC feedback.'
                    : 'Request ' + requestId + ' sent; check receipt/result.');
            }
        } catch (error) {
            try {
                if (path == null || currentPath() === path) report(owner, error.message || String(error));
            } catch (_) { /* The control may already have been detached. */ }
            console.error('Component request:', error);
        } finally {
            if (acquired) busy.delete(path);
        }
    }

    const deviceMailboxes = Object.freeze({
        MOTIONDEVICE: {
            flags: ['bStopMotion', 'bHoming', 'bMoveHome', 'bMoveSafe', 'bMoveToPoint'],
            requests: ['bStopMotion'],
            drafts: ['bMoveHome', 'bMoveSafe', 'bMoveToPoint']
        },
        AXIS: {
            flags: ['bMoveAbsolute', 'bMoveRelative'],
            requests: [],
            drafts: ['bMoveAbsolute', 'bMoveRelative']
        },
        MANIPULATOR: {
            flags: ['bSelectTool', 'bSynchronizeTCP'],
            requests: [],
            drafts: []
        },
        TOOL: {
            flags: ['bConfigure'],
            requests: ['bConfigure'],
            drafts: ['bConfigure']
        },
        GRIPPER: {
            flags: ['bGrip', 'bRelease'],
            requests: ['bGrip', 'bRelease'],
            drafts: []
        },
        CAMERA: {
            flags: ['bTakePicture', 'bMeasure', 'bSelectScene'],
            requests: [],
            drafts: ['bMeasure', 'bSelectScene']
        }
    });

    function deviceSymbol(path, type, suffix) {
        return '%s%' + path + '.HMI_' + type + '_' + suffix + '%/s%';
    }

    function hasFinite(value, fields) {
        return !!value && fields.every(key =>
            typeof value[key] === 'number' && Number.isFinite(value[key]));
    }

    function finitePose(value) {
        return hasFinite(value, ['x', 'y', 'z', 'roll', 'pitch', 'yaw']);
    }

    function commandSettings(value) {
        return !!value &&
            typeof value.Name === 'string' &&
            hasFinite(value, ['Velocity', 'Acceleration', 'Deceleration', 'Jerk', 'Pin', 'fValue', 'nValue', 'ID']) &&
            typeof value.bValue === 'boolean' &&
            !!value.Target && value.Target.ref_frame != null && finitePose(value.Target.pose) &&
            finitePose(value.Pose) && hasFinite(value.Joints, ['joint1', 'joint2', 'joint3', 'joint4', 'joint5', 'joint6']);
    }

    function toolSettings(value) {
        const timeout = v => (typeof v === 'number' && Number.isFinite(v) && v > 0) ||
            (typeof v === 'string' && v.trim().length > 0);
        return !!value && finitePose(value.TCPOffset) &&
            typeof value.bGripLevel === 'boolean' &&
            ['bHasGripFeedback','bHasReleaseFeedback','bHasPartFeedback'].every(k=>typeof value[k]==='boolean') &&
            typeof value.bEnabled === 'boolean' && typeof value.bHmiControlEnabled === 'boolean' &&
            uint(value.nHmiCallerId,0xffffffff) && typeof value.sLogSource === 'string' && typeof value.sLogGroup === 'string' &&
            timeout(value.tTimeoutFailure) && timeout(value.tRobotReadyTimeout) && timeout(value.tTCPCommandTimeout);
    }

    function draftFor(command, kind, draft, componentId) {
        if (!command.drafts.includes(kind.flag)) return null;
        if (!draft || draft.componentId !== componentId || !draft.settings) {
            throw new Error('Prepare a complete command draft for this component first.');
        }
        // A detached snapshot is used for the complete write. Never mutate the
        // data-bound draft or write intermediate parameter fields to the PLC.
        const snapshot = JSON.parse(JSON.stringify(draft));
        const value = snapshot.settings;
        if (kind.type === 'TOOL') {
            if (!toolSettings(value)) throw new Error('Incomplete tool configuration draft.');
        } else {
            if (!commandSettings(value)) throw new Error('Incomplete command settings draft.');
            if (kind.type === 'MOTIONDEVICE' || kind.type === 'AXIS') {
                if (value.Velocity <= 0 || value.Acceleration <= 0) {
                    throw new Error('Specify positive motion velocity and acceleration.');
                }
                if (kind.type === 'AXIS' && (value.Deceleration <= 0 || value.Jerk <= 0)) {
                    throw new Error('Specify positive axis deceleration and jerk.');
                }
            }
        }
        if (kind.flag === 'bMoveToPoint' &&
            (typeof snapshot.pointName !== 'string' || !snapshot.pointName.trim() || snapshot.pointName.length > 80)) {
            throw new Error('Select a named point for this motion.');
        }
        return snapshot;
    }

    function motionReady(status) {
        return status && status.bOperational === true &&
            status.bHmiMotionPending === false && status.stMotionStatus &&
            status.stMotionStatus.bFeedbackValid === true &&
            status.stMotionStatus.bMotionStopped === true;
    }

    function permittedDevice(type, flag, status, motion) {
        switch (type) {
            case 'MOTIONDEVICE':
                return flag === 'bStopMotion' || motionReady(status);
            case 'AXIS':
                return status.bFeedbackValid === true && motionReady(motion);
            case 'MANIPULATOR':
                return status.bTCPCommandPending === false && motion &&
                    motion.stMotionStatus && motion.stMotionStatus.bFeedbackValid === true &&
                    motion.stMotionStatus.bMotionStopped === true &&
                    (flag === 'bSelectTool' || (motionReady(motion) && status.bPhysicalToolConfirmed === true));
            case 'TOOL':
                return true; // The PLC checks accepted configuration state/parameters.
            case 'GRIPPER':
                return status.bBusy === false && status.stGripper &&
                    status.stGripper.bValid === true && status.stGripper.bReady === true;
            case 'CAMERA':
                return status.bAvailable === true && status.bPending === false;
            default:
                return false;
        }
    }

    async function device(owner, currentPath, currentStatus, type, flag, getDraft) {
        let path;
        let acquired = false;
        try {
            const command = deviceMailboxes[type];
            if (!command || !command.flags.includes(flag)) throw new Error('Unknown device command.');
            path = currentPath();
            const base = componentSymbols(path);
            const componentId = identity(currentStatus());
            if (!uint(componentId, 0xffffffff) || componentId === 0) {
                throw new Error('Component identity unavailable.');
            }
            const kind = {type, flag};
            const draft = draftFor(command, kind, getDraft ? getDraft() : null, componentId);
            if (busy.has(path)) throw new Error('Another command is being submitted for this component.');
            busy.add(path);
            acquired = true;
            report(owner, 'Checking device...');
            await checkPending(path);

            const controlSymbol = deviceSymbol(path, type, 'C');
            const reads = [
                read(base.status),
                read(base.control),
                read(deviceSymbol(path, type, 'S')),
                read(controlSymbol)
            ];
            if (type === 'AXIS' || type === 'MANIPULATOR') {
                reads.push(read(deviceSymbol(path, 'MOTIONDEVICE', 'S')));
            }
            const [componentStatus, baseMailbox, status, mailbox, motion] = await Promise.all(reads);
            if (!stillAttached(owner) || identity(componentStatus) !== componentId ||
                currentPath() !== path || identity(currentStatus()) !== componentId) {
                throw new Error('Component selection changed; command not sent.');
            }
            if (draft && global.RobitfDeviceManager && !global.RobitfDeviceManager.guardDraft(owner,path,componentId,type==='MOTIONDEVICE'?'MOTION':type,draft.settings,flag==='bMoveToPoint'?draft.pointName:undefined)) {
                throw new Error('Draft is no longer prepared for this selection.');
            }
            if (draft && JSON.stringify(draftFor(command, kind, getDraft(), componentId)) !== JSON.stringify(draft)) {
                throw new Error('Command draft changed; review and submit again.');
            }
            if (componentStatus.bControlEnabled !== true || !permittedDevice(type, flag, status, motion)) {
                throw new Error('Command is not currently permitted by PLC feedback.');
            }
            if (!flags.every(key => typeof baseMailbox[key] === 'boolean') ||
                flags.some(key => baseMailbox[key]) ||
                !command.flags.every(key => typeof mailbox[key] === 'boolean') ||
                command.flags.some(key => mailbox[key])) {
                throw new Error('PLC command mailbox is busy or unavailable.');
            }

            // Only the typed device command structure is written; status data
            // and the parent component command structure are untouched.
            const payload = JSON.parse(JSON.stringify(mailbox));
            command.flags.forEach(key => { payload[key] = key === flag; });
            let requestId = null;
            if (command.requests.includes(flag)) {
                if (!uint(mailbox.nRequestId, 0xffffffff) || !uint(baseMailbox.nRequestId, 0xffffffff)) {
                    throw new Error('Invalid device request mailbox.');
                }
                requestId = nextRequestId(mailbox.nRequestId, baseMailbox.nRequestId,
                    status.stLastReceipt && status.stLastReceipt.nRequestId,
                    status.stLastResult && status.stLastResult.nRequestId,
                    componentStatus.stLastReceipt && componentStatus.stLastReceipt.nRequestId,
                    componentStatus.stLastResult && componentStatus.stLastResult.nRequestId,
                    componentStatus.stStatus.nActiveRequestId);
                payload.nRequestId = requestId;
            }
            if (draft) {
                payload.stSettings = draft.settings;
                if (flag === 'bMoveToPoint') {
                    payload.sPointName = draft.pointName;
                    const mode=draft.settings.Target.eJointMode;
                    if(![0,1,2].includes(mode))throw Error('Unknown movement mode.');
                    const points=await read(deviceSymbol(path+'.PM','POINTMANAGER','S'));
                    const selected=points.aPointList?.find(p=>p&&p.id>0&&p.name===draft.pointName);
                    if(!selected)throw Error('Named point is no longer available.');
                    if(mode!==0){
                        if(mode===1&&status.bJointHintSupported!==true)throw Error('Adapter does not support Cartesian joint hints.');
                        const source=draft.settings.Target.bJointsValid?draft.settings.Target:selected;
                        if(source.bJointsValid!==true||points.bJointLimitsValid!==true)throw Error('Valid joint data and configured limits required.');
                        for(let i=1;i<=6;i++){const k='joint'+i,v=source.stJoints?.[k];if(!Number.isFinite(v)||!Number.isFinite(points.stJointMin?.[k])||!Number.isFinite(points.stJointMax?.[k])||v<points.stJointMin[k]||v>points.stJointMax[k])throw Error('Joint reference violates configured limits.');}
                    }
                    if(!stillAttached(owner)||currentPath()!==path||identity(currentStatus())!==componentId||JSON.stringify(draftFor(command,kind,getDraft(),componentId))!==JSON.stringify(draft))throw Error('Movement selection or draft changed; no request sent.');
                }
            }
            await publish(path, controlSymbol, payload, command.flags);
            if (currentPath() === path) {
                report(owner, requestId === null
                    ? 'Command sent; check PLC acceptance and status.'
                    : 'Request ' + requestId + ' sent; check receipt/result.');
            }
        } catch (error) {
            try {
                if (path == null || currentPath() === path) report(owner, error.message || String(error));
            } catch (_) { /* The control may already have been detached. */ }
            console.error('Device request:', error);
        } finally {
            if (acquired) busy.delete(path);
        }
    }

    const jogDirections = ['X','Y','Z','Rx','Ry','Rz','Joint1','Joint2','Joint3','Joint4','Joint5','Joint6']
        .reduce((all, axis) => all.concat('bJog' + axis + 'Plus', 'bJog' + axis + 'Minus'), ['bAlignTcpZ']);
    const featureMailboxes = Object.freeze({
        COMMUNICATION: { flags: ['bConnect','bDisconnect','bReconnect','bResetCommunication'], request: true },
        UNITCOMMUNICATION: { flags: ['bStopMotion'], request: true },
        POINTMANAGER: { request: true, flags: ['bSelect','bCreate','bEdit','bUpdateEdit','bCancelEdit','bSave','bDelete','bLoadFile','bSaveFile','bCaptureJoints'] },
        PALLETMANAGER: { flags: ['bConfigure','bResetPallet'] },
        JOG: { flags: ['bStop','bApplyParameters','bSetCustomFrame'], request: true }
    });
    let activeJog = null;
    const boundJog = new WeakSet();

    function copied(value) { return JSON.parse(JSON.stringify(value)); }
    function frameValid(value) { return [0,1,2,3,'BRF','WRF','TRF','CRF'].includes(value); }
    function checkedDraft(getDraft, componentId) {
        const draft = getDraft && getDraft();
        if (!draft || draft.componentId !== componentId || !draft.settings) {
            throw new Error('Prepare a draft assigned to this feature first.');
        }
        return copied(draft.settings);
    }
    function selectedPoint(owner) {
        const grid = owner.getElement().closest('[id$="FeatureGrid"]');
        const element = grid.find('[id$="PointList"]');
        const table = element.length && TcHmi.Controls.get(element.attr('id'));
        const point = table && table.getSelectedRowValue();
        if (!point || !Number.isInteger(point.id) || point.id <= 0) throw new Error('Select a valid point row.');
        return point.id;
    }
    function featurePayload(type, flag, payload, status, draft, pointId) {
        if (type === 'POINTMANAGER') {
            if (status.bFileBusy === true) throw new Error('File operation in progress.');
            if (['bUpdateEdit','bSave','bCaptureJoints'].includes(flag)) payload.nEditedPointId=status.stEditedPoint?.id||0;
            if(flag==='bCaptureJoints'&&status.bCaptureJointsAllowed!==true)throw Error(status.sJointFeedbackReason||'Capture requires confirmed stop and fresh joint feedback.');
            if (flag === 'bSelect') {
                if (!status.bDatabaseReady || !Array.isArray(status.aPointList) ||
                    !status.aPointList.some(point => point && point.id === pointId)) {
                    throw new Error('Point is no longer available.');
                }
                payload.nSelectedPointId = pointId;
            }
            if (['bSelect','bCreate','bEdit','bDelete'].includes(flag) && status.bEditActive) throw new Error('Save or cancel the active point edit first.');
            if (['bEdit','bDelete'].includes(flag) && !(status.nSelectedPointId > 0)) throw new Error('No selected point.');
            if (['bUpdateEdit','bCancelEdit','bSave'].includes(flag) && !status.bEditActive) throw new Error('No active edit.');
            if (['bLoadFile','bSaveFile'].includes(flag) && status.bPersistenceBlocked) throw new Error('PLC persistence is blocked.');
            if (['bCreate','bUpdateEdit'].includes(flag)) {
                if (!draft || typeof draft.sName !== 'string' || !draft.sName.trim() || draft.sName.length > 80 ||
                    !finitePose(draft.stPose) || (flag === 'bCreate' && !frameValid(draft.eFrame))) {
                    throw new Error('Enter a valid point name, pose and frame.');
                }
                if (/[;"\r\n]/.test(draft.sName)) throw new Error('Point names cannot contain semicolons, quotes or line breaks.');
                if(flag==='bCreate'){
                    if(status.bDatabaseReady!==true||!Array.isArray(status.aPointList))throw new Error('Point database is not ready.');
                    if([2,'TRF'].includes(draft.eFrame))throw new Error('Stored points cannot use TRF.');
                    if(status.aPointList.some(p=>p&&p.id>0&&p.name===draft.sName))throw new Error('A point with this name already exists.');
                    if(status.nPointCount>=10||!status.aPointList.some(p=>p&&p.id===0))throw new Error('All 10 point slots are occupied.');
                }
                payload.sName = draft.sName;
                payload.stPose = draft.stPose;
                if(['bCreate','bUpdateEdit'].includes(flag)){
                    if(flag==='bUpdateEdit'&&draft.nEditedPointId!==status.stEditedPoint?.id)throw Error('Draft belongs to another point.');
                    if(!hasFinite(draft.stJoints,['joint1','joint2','joint3','joint4','joint5','joint6'])||typeof draft.bJointsValid!=='boolean'||![0,1,2].includes(draft.eJointMode)||(draft.eJointMode!==0&&!draft.bJointsValid))throw Error('Invalid joint draft or mode.');
                    if(draft.bJointsValid){
                        if(status.bJointLimitsValid!==true)throw Error('Configured joint limits are required.');
                        for(let i=1;i<=6;i++){const k='joint'+i,v=draft.stJoints[k];if(!Number.isFinite(status.stJointMin?.[k])||!Number.isFinite(status.stJointMax?.[k])||status.stJointMin[k]>=status.stJointMax[k]||v<status.stJointMin[k]||v>status.stJointMax[k])throw Error('J'+i+' violates configured limits.');}
                    }
                    if(draft.eJointMode===1&&status.bJointHintSupported!==true)throw Error('Adapter does not support Cartesian joint hints.');
                    payload.stJoints=copied(draft.stJoints);payload.bJointsValid=draft.bJointsValid;payload.eJointMode=draft.eJointMode;
                }
                if (flag === 'bCreate') payload.eFrame = draft.eFrame;
            }
        } else if (type === 'PALLETMANAGER') {
            if (status.bReserved !== false) throw new Error('Pallet is reserved.');
            if (flag === 'bConfigure') {
                if (!draft || !['nSizeX','nSizeY','nSizeZ'].every(k => uint(draft[k],65535) && draft[k] > 0) ||
                    !hasFinite(draft,['fOffsetX','fOffsetY','fOffsetZ']) || !draft.stStart ||
                    !finitePose(draft.stStart.pose) || !frameValid(draft.stStart.ref_frame) || draft.eFillOrder == null) {
                    throw new Error('Invalid pallet configuration draft.');
                }
                payload.stParam = draft;
            }
        } else if (type === 'JOG') {
            if (flag !== 'bStop' && (status.bMoving !== false || payload.bHeld !== false)) throw new Error('Release jog before changing parameters.');
            jogDirections.forEach(k => { payload[k] = false; });
            payload.bHeld = false;
            if (flag === 'bApplyParameters') {
                const fields = ['fLinearStep','fAngularStep','fJointStep','fLinearVelocity','fAngularVelocity','fJointVelocity'];
                if (!hasFinite(draft, fields) || !fields.every(k => draft[k] > 0) ||
                    !frameValid(draft.eFrame) || typeof draft.bContinuousJog !== 'boolean') {
                    throw new Error('Positive jog steps and velocities and a valid frame are required.');
                }
                fields.forEach(k => { payload[k] = draft[k]; });
                payload.eFrame = draft.eFrame;
                payload.bContinuousJog = draft.bContinuousJog;
            } else if (flag === 'bSetCustomFrame') {
                if (!draft || !finitePose(draft.stCustomFrame)) throw new Error('Invalid custom frame draft.');
                payload.stCustomFrame = draft.stCustomFrame;
            }
        }
    }

    async function applyPointBeforeSave(owner,path,currentPath,currentStatus,id,getDraft,draft,status,mailbox) {
        const command=featureMailboxes.POINTMANAGER,symbol=deviceSymbol(path,'POINTMANAGER','C');
        const target=status.stEditedPoint&&status.stEditedPoint.id;
        if(!uint(target,0xffffffff)||!target)throw Error('No edited point to save.');
        const update=copied(mailbox);
        command.flags.forEach(k=>{update[k]=k==='bUpdateEdit';});
        featurePayload('POINTMANAGER','bUpdateEdit',update,status,draft,null);
        update.nRequestId=nextRequestId(mailbox.nRequestId,status.nLastControlRequestId);
        await publish(path,symbol,update,command.flags);
        // The PLC consumes update and save separately. Never save an old edit
        // merely because an ADS write completed; wait for this request's reply.
        for(let attempt=0;attempt<30;attempt++){
            await new Promise(resolve=>setTimeout(resolve,100));
            if(!stillAttached(owner)||currentPath()!==path||identity(currentStatus())!==id)throw Error('Point selection changed; save cancelled.');
            if(JSON.stringify(checkedDraft(getDraft,id))!==JSON.stringify(draft)||
                (global.RobitfDeviceManager&&!global.RobitfDeviceManager.guardDraft(owner,path,id,'POINTMANAGER',draft)))throw Error('Point values changed; save again.');
            const symbols=componentSymbols(path);
            const fresh=await Promise.all([read(symbols.status),read(symbols.control),read(deviceSymbol(path,'FEATURE','S')),read(deviceSymbol(path,'POINTMANAGER','S')),read(symbol)]);
            const [component,base,featureState,point,control]=fresh;
            if(!stillAttached(owner)||currentPath()!==path||identity(currentStatus())!==id||identity(component)!==id)throw Error('Point context changed; save cancelled.');
            if(component.bControlEnabled!==true||featureState.bAvailable!==true||flags.some(k=>base[k]!==false))throw Error('Point control no longer permitted.');
            if(command.flags.some(k=>typeof control[k]!=='boolean'))throw Error('Point mailbox unavailable.');
            if(command.flags.some(k=>control[k])||point.nLastControlRequestId<update.nRequestId)continue;
            if(point.nLastControlRequestId!==update.nRequestId)throw Error('Another point request replaced the update; save cancelled.');
            if(point.bLastAccepted!==true)throw Error(point.stControlDiagnostic&&point.stControlDiagnostic.sMessage||'Point update rejected; nothing saved.');
            const edited=point.stEditedPoint,pose=draft.stPose;
            if(!point.bEditActive||!edited||edited.id!==target||edited.name!==draft.sName||edited.eJointMode!==draft.eJointMode||edited.bJointsValid!==draft.bJointsValid||!Object.keys(draft.stJoints).every(k=>edited.stJoints?.[k]===draft.stJoints[k])||
                !['x','y','z'].every(k=>edited[k]===pose[k])||edited.rx!==pose.roll||edited.ry!==pose.pitch||edited.rz!==pose.yaw){
                console.error('Point update mismatch:',JSON.stringify({point:edited,expected:{name:draft.sName,pose},target,editActive:point.bEditActive}));
                throw Error('PLC edited point differs from the entered values; nothing saved.');
            }
            if(JSON.stringify(checkedDraft(getDraft,id))!==JSON.stringify(draft)||
                (global.RobitfDeviceManager&&!global.RobitfDeviceManager.guardDraft(owner,path,id,'POINTMANAGER',draft)))throw Error('Point values changed; save again.');
            return fresh;
        }
        throw Error('Point update confirmation timed out; nothing saved.');
    }

    async function confirmPointCommand(owner,path,currentPath,currentStatus,id,payload,target){
        for(let attempt=0;attempt<30;attempt++){
            await new Promise(resolve=>setTimeout(resolve,100));
            const [point,component,mailbox]=await Promise.all([read(deviceSymbol(path,'POINTMANAGER','S')),read(componentSymbols(path).status),read(deviceSymbol(path,'POINTMANAGER','C'))]);
            if(!stillAttached(owner)||currentPath()!==path||identity(currentStatus())!==id||identity(component)!==id)throw Error('Point context changed; check PLC feedback.');
            if(point.nLastControlRequestId<payload.nRequestId)continue;
            if(point.nLastControlRequestId!==payload.nRequestId)throw Error('Point request was replaced; check PLC feedback.');
            if(point.bLastAccepted!==true)throw Error(point.stControlDiagnostic?.sMessage||'Point request rejected by PLC.');
            if(featureMailboxes.POINTMANAGER.flags.some(k=>mailbox[k]!==false))continue;
            if(payload.bCreate||payload.bSave){
                const p=payload.bCreate?point.stEditedPoint:point.stSelectedPoint,pose=payload.stPose;
                if(!p||!(p.id>0)||p.name!==payload.sName||!['x','y','z'].every(k=>p[k]===pose[k])||p.rx!==pose.roll||p.ry!==pose.pitch||p.rz!==pose.yaw||
                    (payload.bCreate?point.bEditActive!==true:point.bEditActive!==false||p.id!==target)){
                    console.error('Point confirmation mismatch:',JSON.stringify({point:p,expected:{name:payload.sName,pose},editActive:point.bEditActive,target,creating:payload.bCreate}));
                    throw Error('Point acknowledgement received but stored values do not match; check PLC status.');
                }
            }
            return point;
        }
        throw Error('Point confirmation timed out; check PLC status before retrying.');
    }

    async function feature(owner, currentPath, currentStatus, type, flag, getDraft, directJog) {
        let path, acquired = false;
        try {
            const command = featureMailboxes[type];
            if (!command || !command.flags.includes(flag)) {
                throw new Error('Unknown feature command: type=' + JSON.stringify(type) +
                    ', command=' + JSON.stringify(flag) + '.');
            }
            path = currentPath();
            const symbols = componentSymbols(path);
            const id = identity(currentStatus());
            if (!uint(id,0xffffffff) || !id) throw new Error('Feature identity unavailable.');
            if (type === 'JOG' && flag === 'bStop' && activeJog && activeJog.path === path) {
                activeJog.cancel();
                report(owner, 'Jog release requested; check PLC feedback.');
                return;
            }
            const draft = getDraft ? checkedDraft(getDraft,id) : null;
            const pointId = type === 'POINTMANAGER' && flag === 'bSelect' ? selectedPoint(owner) : null;
            if (busy.has(path)) throw new Error('Another command is in progress.');
            busy.add(path); acquired = true;
            await checkPending(path);
            const symbol = deviceSymbol(path,type,'C');
            let [componentStatus, baseMailbox, featureStatus, status, mailbox] = await Promise.all([
                read(symbols.status), read(symbols.control), read(deviceSymbol(path,'FEATURE','S')),
                read(deviceSymbol(path,type,'S')), read(symbol)
            ]);
            if (!stillAttached(owner) || currentPath() !== path || identity(currentStatus()) !== id || identity(componentStatus) !== id) {
                throw new Error('Feature selection changed; command not sent.');
            }
            if (componentStatus.bControlEnabled !== true || featureStatus.bAvailable !== true) throw new Error('Feature control not permitted.');
            if (flags.some(k => baseMailbox[k] !== false) || command.flags.some(k => mailbox[k] !== false)) throw new Error('Mailbox busy or unavailable.');
            if (draft && global.RobitfDeviceManager && !global.RobitfDeviceManager.guardDraft(owner,path,id,type,draft)) throw new Error('Draft is no longer prepared for this selection.');
            if (draft && JSON.stringify(checkedDraft(getDraft,id)) !== JSON.stringify(draft)) throw new Error('Draft changed; submit again.');
            if (pointId !== null && selectedPoint(owner) !== pointId) throw new Error('Point selection changed.');
            if(type==='POINTMANAGER'&&flag==='bSave'&&draft){
                [componentStatus,baseMailbox,featureStatus,status,mailbox]=await applyPointBeforeSave(owner,path,currentPath,currentStatus,id,getDraft,draft,status,mailbox);
            }
            const payload = copied(mailbox);
            command.flags.forEach(k => { payload[k] = k === flag; });
            let settings=draft;
            if(directJog){
                const numeric=['fLinearStep','fAngularStep','fJointStep','fLinearVelocity','fAngularVelocity','fJointVelocity'];
                if(type!=='JOG'||flag!=='bApplyParameters'||![...numeric,'eFrame','bContinuousJog'].includes(directJog.field))throw Error('Invalid direct jog parameter.');
                settings={};
                [...numeric,'eFrame','bContinuousJog'].forEach(k=>{settings[k]=mailbox[k];});
                settings[directJog.field]=directJog.value;
                if(typeof settings.bContinuousJog!=='boolean')throw Error('Invalid jog mode.');
            }
            featurePayload(type,flag,payload,status,settings,pointId);
            if (command.request) {
                if (!uint(mailbox.nRequestId,0xffffffff) || !uint(baseMailbox.nRequestId,0xffffffff)) throw new Error('Invalid request mailbox.');
                // Communication and unit communication inherit the same PLC component request sequence.
                const other = type === 'UNITCOMMUNICATION' ? await read(deviceSymbol(path,'COMMUNICATION','C')) : null;
                if (currentPath() !== path || identity(currentStatus()) !== id || !stillAttached(owner)) throw new Error('Feature selection changed.');
                if (other && (!uint(other.nRequestId,0xffffffff) || featureMailboxes.COMMUNICATION.flags.some(k => other[k] !== false))) throw new Error('Base communication mailbox busy.');
                payload.nRequestId = nextRequestId(mailbox.nRequestId,baseMailbox.nRequestId,other && other.nRequestId,
                    status.nLastControlRequestId,status.stLastReceipt && status.stLastReceipt.nRequestId, status.stLastResult && status.stLastResult.nRequestId,
                    componentStatus.stLastReceipt && componentStatus.stLastReceipt.nRequestId,
                    componentStatus.stLastResult && componentStatus.stLastResult.nRequestId,
                    componentStatus.nDiagnosticRequestId,componentStatus.stStatus.nActiveRequestId);
            }
            const issued=copied(payload);
            await publish(path,symbol,payload,command.flags);
            if(type==='POINTMANAGER'){
                await confirmPointCommand(owner,path,currentPath,currentStatus,id,issued,status.stEditedPoint?.id);
                const messages={bCreate:'Point created for editing. Press Save point to store it.',bSave:'Point saved in the PLC point database.',bEdit:'Point ready for editing.',bSelect:'Point selected.',bCancelEdit:'Point edit cancelled.',bDelete:'Point deleted.',bLoadFile:'Load accepted; check file completion.',bSaveFile:'Save file accepted; check file completion.'};
                report(owner,messages[flag]||'Point command accepted by PLC.');return;
            }
            if (type === 'JOG') {
                let accepted = false;
                for (let attempt = 0; attempt < 30; attempt++) {
                    await new Promise(resolve => setTimeout(resolve,100));
                    const fresh = await read(deviceSymbol(path,'JOG','S'));
                    if (!stillAttached(owner) || currentPath() !== path || identity(currentStatus()) !== id) {
                        throw new Error('Jog selection changed; check PLC feedback.');
                    }
                    if (fresh.nLastControlRequestId < payload.nRequestId) continue;
                    if (fresh.nLastControlRequestId !== payload.nRequestId) throw new Error('Jog request was replaced; check PLC feedback.');
                    if (fresh.bLastAccepted !== true) throw new Error(fresh.stControlDiagnostic && fresh.stControlDiagnostic.sMessage || 'Jog request rejected.');
                    if (flag === 'bSetCustomFrame') {
                        if (fresh.nLastCustomFrameRequestId !== payload.nRequestId) continue;
                        if (fresh.stCustomFrameDiagnostic && fresh.stCustomFrameDiagnostic.eCode !== 0) {
                            throw new Error(fresh.stCustomFrameDiagnostic.sMessage || 'Custom frame rejected.');
                        }
                    }
                    accepted = true;
                    break;
                }
                if (!accepted) throw new Error('Jog acceptance timed out; check PLC feedback before retrying.');
                report(owner, flag === 'bStop' ? 'Jog stop requested; wait for verified standstill.' : 'Jog parameters accepted by PLC.');
                return;
            }
            if (currentPath() === path) report(owner,'Command sent; check PLC acceptance and status.');
        } catch (error) {
            try { if (path == null || currentPath() === path) report(owner,error.message || String(error)); } catch (_) {}
            console.error('Feature command:',error);
        } finally { if (acquired) busy.delete(path); }
    }

    function jogPermitted(status, direction) {
        const cap = direction === 'bAlignTcpZ' ? 'bSupportsAlignTcpZ' : direction.includes('Joint') ? 'bSupportsJoint' : 'bSupportsCartesian';
        return status.bOperational === true && status.bActualValid === true && status[cap] === true;
    }

    // Only direct pointer holds can initiate jog (no click-toggle or keyboard repeat).
    // A single awaited ADS write at a time; release/cancel/blur/hide/detach end
    // the heartbeat. The PLC's independent watchdog remains authoritative.
    function bindJog(owner, currentPath, currentStatus, direction) {
        const element = owner && owner.getElement()[0];
        if (!element || boundJog.has(element) || !jogDirections.includes(direction)) return;
        boundJog.add(element);
        element.addEventListener('pointerdown', event => {
            if (!event.isPrimary || event.button !== 0 || activeJog || owner.getIsEnabled() !== true || document.hidden) return;
            const pointer = event.pointerId;
            let cancelled = false, path, acquired = false, touched = false, lastPayload, symbol;
            const cancel = () => { cancelled = true; };
            const end = ev => { if (ev.pointerId === pointer) cancel(); };
            const visibility = () => { if (document.hidden) cancel(); };
            const move = ev => {
                if (ev.pointerId !== pointer) return;
                const bounds = element.getBoundingClientRect();
                if (ev.clientX < bounds.left || ev.clientX > bounds.right || ev.clientY < bounds.top || ev.clientY > bounds.bottom) cancel();
            };
            const session = { path:null, cancel };
            activeJog = session;
            window.addEventListener('pointerup',end,true);
            window.addEventListener('pointercancel',end,true);
            window.addEventListener('pointermove',move,true);
            element.addEventListener('contextmenu',cancel);
            window.addEventListener('blur',cancel);
            window.addEventListener('pagehide',cancel);
            document.addEventListener('visibilitychange',visibility);
            element.addEventListener('lostpointercapture',end);
            // Prevent a hold from following a pointer outside the command target.
            element.addEventListener('pointerleave',end);
            const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
            function heartbeat(payload, held) {
                if (!uint(payload.nHeartbeat,0xffffffff)) throw new Error('Invalid jog heartbeat.');
                payload.nHeartbeat = (payload.nHeartbeat + 1) >>> 0;
                payload.bHeld = held;
                jogDirections.forEach(k => { payload[k] = held && k === direction; });
                featureMailboxes.JOG.flags.forEach(k => { payload[k] = false; });
                return payload;
            }
            (async () => {
                try {
                    path = currentPath(); session.path = path;
                    const base = componentSymbols(path);
                    const id = identity(currentStatus());
                    if (!uint(id,0xffffffff) || !id || busy.has(path)) throw new Error('Jog feature unavailable or busy.');
                    busy.add(path); acquired = true;
                    await checkPending(path);
                    symbol = deviceSymbol(path,'JOG','C');
                    const live = () => !cancelled && !document.hidden && stillAttached(owner) && owner.getIsEnabled() === true &&
                        currentPath() === path && identity(currentStatus()) === id;
                    async function refresh() {
                        const [component, baseMailbox, featureStatus, status, mailbox] = await Promise.all([
                            read(base.status), read(base.control), read(deviceSymbol(path,'FEATURE','S')),
                            read(deviceSymbol(path,'JOG','S')), read(symbol)
                        ]);
                        if (!live() || identity(component) !== id || component.bControlEnabled !== true ||
                            featureStatus.bAvailable !== true || !jogPermitted(status,direction) ||
                            flags.some(k => baseMailbox[k] !== false) || featureMailboxes.JOG.flags.some(k => mailbox[k] !== false)) {
                            throw new Error('Jog hold ended or PLC feedback not permitted.');
                        }
                        return {status, mailbox};
                    }
                    let snapshot = await refresh();
                    if (snapshot.mailbox.bHeld !== false || jogDirections.some(k => snapshot.mailbox[k] !== false)) throw new Error('Jog mailbox is not neutral.');
                    // Establish a fresh neutral heartbeat before issuing a direction.
                    lastPayload = heartbeat(copied(snapshot.mailbox),false);
                    touched = true;
                    let sentAt = performance.now();
                    await write(symbol,lastPayload);
                    await delay(120);
                    snapshot = await refresh();
                    if (performance.now() - sentAt >= 350 || !snapshot.status.bHmiWatchdogValid || snapshot.mailbox.bHeld !== false ||
                        snapshot.mailbox.nHeartbeat !== lastPayload.nHeartbeat) throw new Error('Jog watchdog not ready.');
                    while (live()) {
                        if (performance.now() - sentAt >= 350) throw new Error('Jog heartbeat delayed; release and press again.');
                        lastPayload = heartbeat(copied(snapshot.mailbox),true);
                        sentAt = performance.now();
                        await write(symbol,lastPayload);
                        await delay(100);
                        if (!live()) break;
                        snapshot = await refresh();
                        if (snapshot.mailbox.nHeartbeat !== lastPayload.nHeartbeat || snapshot.mailbox.bHeld !== true ||
                            !snapshot.status.bHmiWatchdogValid || jogDirections.some(k => snapshot.mailbox[k] !== (k === direction))) {
                            throw new Error('Jog ownership or watchdog changed.');
                        }
                    }
                } catch (error) {
                    if (!cancelled) {
                        try { if (path == null || currentPath() === path) report(owner,error.message || String(error)); } catch (_) {}
                        console.error('Jog hold:',error);
                    }
                } finally {
                    cancel();
                    if (touched && lastPayload) {
                        try {
                            const neutral = copied(lastPayload);
                            neutral.bHeld = false;
                            jogDirections.forEach(k => { neutral[k] = false; });
                            featureMailboxes.JOG.flags.forEach(k => { neutral[k] = k === 'bStop'; });
                            // Release first, even if allocating a stop request fails. This
                            // write must never refresh the hold watchdog.
                            neutral.bStop = false;
                            await write(symbol,neutral);
                            const [component, baseMailbox, status, mailbox] = await Promise.all([
                                read(componentSymbols(path).status), read(componentSymbols(path).control),
                                read(deviceSymbol(path,'JOG','S')), read(symbol)
                            ]);
                            neutral.nRequestId = nextRequestId(mailbox.nRequestId, baseMailbox.nRequestId,
                                status.nLastControlRequestId, component.nDiagnosticRequestId,
                                component.stLastReceipt && component.stLastReceipt.nRequestId,
                                component.stLastResult && component.stLastResult.nRequestId,
                                component.stStatus.nActiveRequestId);
                            neutral.bStop = true;
                            await publish(path,symbol,neutral,featureMailboxes.JOG.flags);
                        } catch (error) { console.error('Jog release write:',error); }
                    }
                    window.removeEventListener('pointerup',end,true);
                    window.removeEventListener('pointercancel',end,true);
                    window.removeEventListener('pointermove',move,true);
                    element.removeEventListener('contextmenu',cancel);
                    window.removeEventListener('blur',cancel);
                    window.removeEventListener('pagehide',cancel);
                    document.removeEventListener('visibilitychange',visibility);
                    element.removeEventListener('lostpointercapture',end);
                    element.removeEventListener('pointerleave',end);
                    if (acquired) busy.delete(path);
                    if (activeJog === session) activeJog = null;
                }
            })();
        });
    }

    // Acknowledge a specific diagnostic activation, never an array index.
    async function acknowledgeDiagnostic(owner, row, stillSelected) {
        const path = row.path;
        let acquired = false;
        const matches = status => status && status.nSessionHi === row.sessionHi &&
            status.nSessionLo === row.sessionLo && status.nRevision === row.revision &&
            Array.isArray(status.aDiagnostics) && status.aDiagnostics.some(d =>
                d && d.bValid === true && d.bAcknowledged === false &&
                d.nDiagnosticInstanceId === row.instanceId);
        try {
            const base = componentSymbols(path);
            if (!uint(row.componentId,0xffffffff) || !row.componentId ||
                !uint(row.instanceId,0xffffffff) || !row.instanceId ||
                !uint(row.revision,0xffffffff) || !uint(row.sessionHi,0xffffffff) ||
                !uint(row.sessionLo,0xffffffff) || (!row.sessionHi && !row.sessionLo)) {
                throw new Error('Diagnostic identity unavailable.');
            }
            if (busy.has(path)) throw new Error('Another request is being submitted for this component.');
            busy.add(path); acquired = true;
            await checkPending(path);
            const symbol = deviceSymbol(path,'MESSENGER','C');
            const statusSymbol = deviceSymbol(path,'MESSENGER','S');
            const [componentStatus,status,mailbox] = await Promise.all([read(base.status),read(statusSymbol),read(symbol)]);
            if (!stillAttached(owner) || !stillSelected() || identity(componentStatus) !== row.componentId ||
                componentStatus.bControlEnabled !== true || !matches(status)) {
                throw new Error('Diagnostic or component changed; select it again.');
            }
            if (mailbox.bAcknowledge !== false || !uint(mailbox.nRequestId,0xffffffff) ||
                !uint(status.nLastAckRequestId,0xffffffff)) throw new Error('Diagnostic mailbox busy or unavailable.');
            const requestId = nextRequestId(mailbox.nRequestId,status.nLastAckRequestId);
            const payload = {nRequestId:requestId,nComponentId:row.componentId,
                nDiagnosticInstanceId:row.instanceId,nDiagnosticRevision:row.revision,
                nSessionHi:row.sessionHi,nSessionLo:row.sessionLo,bAcknowledge:true};
            if (!stillAttached(owner) || !stillSelected()) throw new Error('Selection changed.');
            await publish(path,symbol,payload,['bAcknowledge']);
            const deadline = Date.now()+5000;
            while (Date.now()<deadline) {
                const result = await read(statusSymbol);
                if(result.nSessionHi !== row.sessionHi || result.nSessionLo !== row.sessionLo) throw new Error('PLC diagnostic session changed; result unknown.');
                if(result.nLastAckRequestId === requestId) {
                    if(result.bLastAckAccepted !== true) throw new Error('PLC rejected acknowledgement; refresh the diagnostic.');
                    return 'Acknowledgement accepted by PLC.';
                }
                if(result.nLastAckRequestId > requestId) throw new Error('Acknowledgement result superseded; check PLC status.');
                await new Promise(resolve=>setTimeout(resolve,150));
            }
            throw new Error('Acknowledgement result not received; check PLC status before retrying.');
        } finally { if(acquired) busy.delete(path); }
    }

    // ULINT is transported as either an exact decimal string or a safe JSON number.
    // Never coerce an already rounded JSON number into an identifier.
    function executionId(value) {
        if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
        if (typeof value === 'string' && /^\d{1,20}$/.test(value)) {
            const n = BigInt(value);
            if (n <= BigInt('18446744073709551615')) return n;
        }
        throw Error('PLC ULINT is not losslessly represented.');
    }
    function executionWire(n, sample) {
        if (typeof sample === 'string') return n.toString();
        if (typeof sample === 'number' && n <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(n);
        throw Error('PLC transport cannot represent this ULINT safely.');
    }
    const executionFlags = ['bExecute','bPause','bResume','bAbort'];
    const execPermissions = {bExecute:'bCanExecute',bPause:'bCanPause',bResume:'bCanResume',bAbort:'bCanAbort'};
    const uncertainExecutions = new Map();
    let lastExecutionRequest = BigInt(0);
    function executionDeadline(promise, ms=5000) {
        let timer;
        return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PLC communication timed out; check the receipt before retrying.')),ms);})])
            .finally(()=>clearTimeout(timer));
    }
    async function execution(owner, context, flag, displayed, feedback) {
        const path=context.path;
        let acquired=false, requestId=null, submitted=false;
        const reportExec = msg => { if (feedback) feedback(msg); };
        const current = () => stillAttached(owner) && global.RobitfExecutionManager &&
            global.RobitfExecutionManager.canCommand(owner,context);
        try {
            if (!executionFlags.includes(flag) || !current()) throw Error('Manual execution not enabled or selection expired.');
            const base=componentSymbols(path), symbol=deviceSymbol(path,'EXECUTABLE_V2','C'), ss=deviceSymbol(path,'EXECUTABLE_V2','S');
            const shownId=displayed.stExecution.bValid===true ? executionId(displayed.stExecution.nExecutionId) : BigInt(0);
            if (flag!=='bExecute' && shownId===BigInt(0)) throw Error('No valid selected execution.');
            if (busy.has(path)) throw Error('Another request is being submitted for this component.');
            busy.add(path); acquired=true;
            reportExec('Checking execution…');
            await executionDeadline(checkPending(path));
            const [c,s,m,bc] = await executionDeadline(Promise.all([read(base.status),read(ss),read(symbol),read(base.control)]));
            if (!current() || identity(c)!==context.componentId || c.bControlEnabled!==true) throw Error('Identity, selection or PLC permission changed.');
            if (!s || !s.stExecution || !s.stLastReceipt || !m || !executionFlags.every(k=>m[k]===false) ||
                !bc || !flags.every(k=>bc[k]===false)) throw Error('PLC mailbox busy or invalid.');
            const previous=uncertainExecutions.get(path);
            if (previous!==undefined) {
                if (executionId(s.stLastReceipt.nRequestId)!==previous) throw Error('Previous execution request outcome unknown; inspect PLC receipt before retrying.');
                uncertainExecutions.delete(path);
            }
            const freshId=s.stExecution.bValid===true ? executionId(s.stExecution.nExecutionId) : BigInt(0);
            if (shownId!==freshId || s[execPermissions[flag]]!==true ||
                (flag!=='bExecute' && s.bHmiOwnsExecution!==true)) throw Error('Execution or permission changed; refresh and select again.');
            const floor=executionId(s.nRequestIdFloor), mailboxId=executionId(m.nRequestId), receiptId=executionId(s.stLastReceipt.nRequestId);
            requestId=[BigInt(Date.now()),lastExecutionRequest+BigInt(1),floor+BigInt(1),mailboxId+BigInt(1),receiptId+BigInt(1)].reduce((a,b)=>a>b?a:b);
            if (requestId>BigInt('18446744073709551615')) throw Error('ULINT request ID exhausted.');
            const payload={nRequestId:executionWire(requestId,m.nRequestId),nComponentId:context.componentId,
                nExecutionId:executionWire(flag==='bExecute'?BigInt(0):freshId,m.nExecutionId)};
            executionFlags.forEach(k=>payload[k]=k===flag);
            if (!current()) throw Error('Selection changed before submission.');
            lastExecutionRequest=requestId;submitted=true;uncertainExecutions.set(path,requestId);
            await executionDeadline(publish(path,symbol,payload,executionFlags));
            const deadline=Date.now()+6000;
            while(Date.now()<deadline) {
                const status=await executionDeadline(read(ss),Math.max(1,deadline-Date.now()));
                const rid=executionId(status.stLastReceipt.nRequestId);
                if (rid===requestId) {
                    uncertainExecutions.delete(path);
                    const receipt=status.stLastReceipt;
                    if(receipt.bAccepted!==true) throw Error('PLC rejected request: '+String(receipt.stError?.sMessage||receipt.stError?.eCode||'unknown reason'));
                    const acceptedId=executionId(receipt.nExecutionId);
                    if(acceptedId===BigInt(0) || (flag!=='bExecute' && acceptedId!==freshId))
                        throw Error('Receipt execution identity mismatch; inspect PLC status.');
                    reportExec('PLC accepted request '+requestId+' (execution '+acceptedId+'). Await execution status.');
                    return;
                }
                if (rid>requestId) throw Error('Receipt superseded; execution outcome unknown.');
                await new Promise(resolve=>setTimeout(resolve,150));
            }
            throw Error('No matching PLC receipt; check execution status before retrying.');
        } catch(e) {
            reportExec((submitted?'Request feedback: ':'Not submitted: ')+(e.message||String(e)));
        } finally { if(acquired)busy.delete(path); }
    }

    function setJogParameter(owner,currentPath,currentStatus,field,value){
        return feature(owner,currentPath,currentStatus,'JOG','bApplyParameters',null,{field,value});
    }
    async function setJogDisplayFrame(owner,currentPath,currentStatus,value){
        try{
            if(![0,1,2,3].includes(value))throw Error('Invalid TCP display frame.');
            const path=currentPath(),id=identity(currentStatus());
            const fresh=await read(componentSymbols(path).status);
            if(!stillAttached(owner)||currentPath()!==path||!id||identity(fresh)!==id||identity(currentStatus())!==id||
                (global.RobitfDeviceManager&&!global.RobitfDeviceManager.guardOwner(owner)))throw Error('Device selection changed.');
            const symbol=deviceSymbol(path,'JOG','C').replace('%/s%','::eDisplayFrame%/s%');
            await write(symbol,value);
        }catch(e){report(owner,e.message||String(e));}
    }
    global.RobitfRequestManager = Object.freeze({ component, device, feature, setJogParameter, setJogDisplayFrame, bindJog, nextRequestId, acknowledgeDiagnostic, execution, executionId });
})(window);
