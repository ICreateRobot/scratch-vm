const BlockType = require('../../extension-support/block-type');
const ArgumentType = require('../../extension-support/argument-type');

const currentMode = require('../../util/mode');
const formatMessage = require('format-message');

const STORAGE_KEY = 'zeroth.websocket.config';
const DEFAULT_PORT = '8765';
const PROTOCOL_VERSION = '1.4';
const blockico = require('./zerothLogo.png');

// 动作执行等待状态上报事件的最长等待时间（毫秒）
const ACTION_EVENT_TIMEOUT = 60000;

// 是否启用关节舵机角度范围检查（true: 检查范围；false: 不检查范围）
// 可在此处修改，或在浏览器/控制台设置 window.ENABLE_JOINT_ANGLE_LIMIT_CHECK
let ENABLE_JOINT_ANGLE_LIMIT_CHECK = false;
if (typeof window !== 'undefined') {
    window.ENABLE_JOINT_ANGLE_LIMIT_CHECK = false;
}

// 舵机角度极限范围 [min, max]（根据 度数范围.png）
const JOINT_ANGLE_LIMITS = {
    'left_shoulder_pitch': [-165, 100],
    'left_shoulder_yaw': [-10, 95],
    'left_elbow_yaw': [-107, 40],
    'right_shoulder_pitch': [-165, 100],
    'right_shoulder_yaw': [-95, 10],
    'right_elbow_yaw': [-40, 107],
    'left_hip_yaw': [-8, 8],
    'left_hip_roll': [-20, 20],
    'left_hip_pitch': [-78, 123],
    'left_knee': [-78, 133],
    'left_ankle_pitch': [-95, 108],
    'left_ankle_roll': [-60, 30],
    'right_hip_yaw': [-8, 8],
    'right_hip_roll': [-20, 20],
    'right_hip_pitch': [-78, 123],
    'right_knee': [-78, 133],
    'right_ankle_pitch': [-95, 108],
    'right_ankle_roll': [-30, 60],
    // 别名支持
    'left_arm_shoulder_pitch': [-165, 100],
    'left_arm_shoulder_roll': [-10, 95],
    'left_arm_elbow_roll': [-107, 40],
    'right_arm_shoulder_pitch': [-165, 100],
    'right_arm_shoulder_roll': [-95, 10],
    'right_arm_elbow_roll': [-40, 107],
    'left_leg_hip_yaw': [-8, 8],
    'left_leg_hip_roll': [-20, 20],
    'left_leg_hip_pitch': [-78, 123],
    'left_leg_knee_pitch': [-78, 133],
    'left_leg_ankle_pitch': [-95, 108],
    'left_leg_ankle_roll': [-60, 30],
    'right_leg_hip_yaw': [-8, 8],
    'right_leg_hip_roll': [-20, 20],
    'right_leg_hip_pitch': [-78, 123],
    'right_leg_knee_pitch': [-78, 133],
    'right_leg_ankle_pitch': [-95, 108],
    'right_leg_ankle_roll': [-30, 60],
    'head_yaw': [-90, 40],
    'head_pitch': [-31, 37]
};

const getErrorCodeDesc = code => {
    const id = `zeroth.errcode.${code}`;
    const defaults = {
        0: 'Success / Request Accepted',
        1001: 'JSON parsing failed',
        1002: 'Invalid field/UUID or missing business parameters',
        1003: 'Unsupported request type',
        1004: 'Invalid parameters or motion precondition not met',
        1005: 'Joint angle, motion state, or motor feedback missing/expired',
        2005: 'System state sync in progress, or motion service busy',
        3002: 'No available emoji command record',
        4001: 'Audio service unavailable, failed or timed out',
        5001: 'Internal error, state sync failed, or abnormal response'
    };
    if (defaults[code]) {
        return formatMessage({
            id,
            default: defaults[code],
            description: id
        });
    }
    return '';
};

const JOINTS = [
    'left_shoulder_pitch',
    'left_shoulder_yaw',
    'left_elbow_yaw',
    'left_gripper',
    'right_shoulder_pitch',
    'right_shoulder_yaw',
    'right_elbow_yaw',
    'right_gripper',
    'left_hip_yaw',
    'left_hip_roll',
    'left_hip_pitch',
    'left_knee',
    'left_ankle_pitch',
    'left_ankle_roll',
    'right_hip_yaw',
    'right_hip_roll',
    'right_hip_pitch',
    'right_knee',
    'right_ankle_pitch',
    'right_ankle_roll'
];

// 上半身（手臂）关节列表（不含预留夹爪）
const UPPER_BODY_JOINTS = [
    'left_shoulder_pitch',
    'left_shoulder_yaw',
    'left_elbow_yaw',
    'right_shoulder_pitch',
    'right_shoulder_yaw',
    'right_elbow_yaw'
];

// 夹爪保留槽位索引（发送时需强制置 0）
const RESERVED_GRIPPER_INDEXES = [3, 7];

// 下半身关节单次设置允许的最大角度变化量（度）
// 关节名包含 hip / knee / ankle 视为下半身关节，可在此直接修改上限
const MAX_LOWER_BODY_DELTA = 10;

// 下半身关节关键字
const LOWER_BODY_KEYWORDS = ['hip', 'knee', 'ankle'];

const getJointStatusDesc = code => {
    switch (code) {
        case 0:
            return formatMessage({
                id: 'zeroth.status.moving',
                default: 'Moving',
                description: 'zeroth.status.moving'
            });
        case 1:
            return formatMessage({
                id: 'zeroth.status.locked',
                default: 'Locked',
                description: 'zeroth.status.locked'
            });
        case 2:
            return formatMessage({
                id: 'zeroth.status.released',
                default: 'Released',
                description: 'zeroth.status.released'
            });
        case -1:
            return formatMessage({
                id: 'zeroth.status.error',
                default: 'Fault',
                description: 'zeroth.status.error'
            });
        default:
            return formatMessage({
                id: 'zeroth.status.unknown',
                default: 'Unknown Status',
                description: 'zeroth.status.unknown'
            });
    }
};

const blockIconURI =
    'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDAiIGhlaWdodD0iNDAiIHZpZXdCb3g9IjAgMCA0MCA0MCIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48dGl0bGU+cGVuLWljb248L3RpdGxlPjxnIHN0cm9rZT0iIzU3NUU3NSIgZmlsbD0ibm9uZSIgZmlsbC1ydWxlPSJldmVub2RkIiBzdHJva2UtbGluZWNhcD0icm91bmQiIHN0cm9rZS1saW5lam9pbj0icm91bmQiPjxwYXRoIGQ9Ik04Ljc1MyAzNC42MDJsLTQuMjUgMS43OCAxLjc4My00LjIzN2MxLjIxOC0yLjg5MiAyLjkwNy01LjQyMyA1LjAzLTcuNTM4TDMxLjA2NiA0LjkzYy44NDYtLjg0MiAyLjY1LS40MSA0LjAzMi45NjcgMS4zOCAxLjM3NSAxLjgxNiAzLjE3My45NyA0LjAxNUwxNi4zMTggMjkuNTljLTIuMTIzIDIuMTE2LTQuNjY0IDMuOC03LjU2NSA1LjAxMiIgZmlsbD0iI0ZGRiIvPjxwYXRoIGQ9Ik0yOS40MSA2LjExcy00LjQ1LTIuMzc4LTguMjAyIDUuNzcyYy0xLjczNCAzLjc2Ni00LjM1IDEuNTQ2LTQuMzUgMS41NDYiLz48cGF0aCBkPSJNMzYuNDIgOC44MjVjMCAuNDYzLS4xNC44NzMtLjQzMiAxLjE2NGwtOS4zMzUgOS4zYy4yODItLjI5LjQxLS42NjguNDEtMS4xMiAwLS44NzQtLjUwNy0xLjk2My0xLjQwNi0yLjg2OC0xLjM2Mi0xLjM1OC0zLjE0Ny0xLjgtNC4wMDItLjk5TDMwLjk5IDUuMDFjLjg0NC0uODQgMi42NS0uNDEgNC4wMzUuOTYuODk4LjkwNCAxLjk4MiAxLjM5NiAyLjg1NSA0Ljg3NSIvPjwvZz48L3N2Zz4=';

class Zeroth {
    constructor(runtime) {
        this.runtime = runtime;

        this.mode = true;

        this.ws = null;

        this.connected = false;

        this.connecting = false;

        this.pendingRequests = new Map();

        // 等待 robot.action.event 的 waiter: trace -> { resolve, reject, timer }
        this._actionWaiters = new Map();

        // 头部按键当前是否按下（由 hardware.key.event 维护）
        this.headKeyPressed = false;

        this.modal = null;

        this.errorModal = null;

        this.lastStatus = null;

        this.lastAngles = null;

        this.lastEmoji = null;

        // 设置关节角度的串行队列
        this._angleSetQueue = Promise.resolve();

        // 全局中止标志：收到 stopAll 时置 true，所有阻塞轮询/队列检测到后停止
        this._aborted = false;
        // 每次 stopAll 递增，用于让旧的阻塞循环识别自己已被作废
        this._abortToken = 0;

        // 心跳相关
        this.heartbeatTimer = null;
        this.heartbeatMissCount = 0;

        this.config = this.loadConfig();

        this.channelMode = new BroadcastChannel('mode');

        this.channelMode.addEventListener('message', event => {
            this.mode = event.data;
            currentMode.setMode(event.data);
        });

        // 全局停止广播：通知所有正在阻塞/发送中的指令立即停止
        this.stopAll = new BroadcastChannel('stopAll');
        this.stopAll.addEventListener('message', () => {
            this.sendStopMotion();
            this.abortAll();
        });

        // 页面刷新后，尝试恢复之前的连接
        if (this.config.autoConnect && this.config.ip) {
            setTimeout(() => {
                this.connectSocket();
            }, 1000);
        }
    }

    /**
     * 发送底层停止运动指令（无超时等待，直接推送至 WebSocket 文本帧）
     */
    sendStopMotion() {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            return;
        }
        try {
            const request = {
                type: 'motion.control',
                trace: this.generateUUID(),
                timestamp: Date.now(),
                payload: {
                    operation: 'stop'
                }
            };
            this.ws.send(JSON.stringify(request));
            console.log('Stop motion command sent (motion.control stop)');
        } catch (e) {
            console.warn('Failed to send stop motion command:', e);
        }
    }

    /**
     * 中止所有正在进行的阻塞操作与串行队列
     */
    abortAll() {
        console.log('stopAll received, aborting all blocking commands');

        this._aborted = true;
        this._abortToken += 1;

        // 立即中止所有 pending 请求
        this.rejectAllPending(new Error(formatMessage({
            id: 'zeroth.error.globalStop',
            default: 'Global stop command received',
            description: 'zeroth.error.globalStop'
        })));

        // 立即中止所有等待动作事件的 waiter
        this.rejectAllActionWaiters(new Error(formatMessage({
            id: 'zeroth.error.globalStop',
            default: 'Global stop command received',
            description: 'zeroth.error.globalStop'
        })));

        // 释放串行队列，避免后续积木因上一个未完成而卡住
        this._angleSetQueue = Promise.resolve();

        // 下一轮事件循环后自动复位，允许用户重新执行指令
        setTimeout(() => {
            this._aborted = false;
        }, 0);
    }

    /**
     * 供阻塞循环检查是否应中止
     */
    isAborted(token) {
        return this._aborted || this._abortToken !== token;
    }

    /**
     * 是否下半身关节（名称包含 hip / knee / ankle）
     */
    isLowerBodyJoint(joint) {
        const name = String(joint || '').toLowerCase();
        return LOWER_BODY_KEYWORDS.some(keyword => name.includes(keyword));
    }

    /**
     * 显示 toast 提示
     */
    showToast(message, duration = 3000) {
        // 如果 toast 容器不存在，则创建一个
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            Object.assign(container.style, {
                position: 'fixed',
                top: '20px',
                right: '20px',
                zIndex: 9999,
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
            });
            document.body.appendChild(container);
        }

        // 创建 toast 元素
        const toast = document.createElement('div');

        toast.textContent = message;

        // 样式设置
        Object.assign(toast.style, {
            background: '#333',
            color: '#fff',
            padding: '10px 20px',
            borderRadius: '8px',
            boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
            opacity: '0',
            transform: 'translateY(-20px)',
            transition: 'opacity 0.3s ease, transform 0.3s ease',
            maxWidth: '300px'
        });

        // 添加 toast 到容器
        container.appendChild(toast);

        // 强制触发重绘以启用动画
        requestAnimationFrame(() => {
            toast.style.opacity = '1';
            toast.style.transform = 'translateY(0)';
        });

        // duration 毫秒后移除
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateY(-20px)';
            setTimeout(() => {
                toast.remove();
                // 若容器内无子元素则移除容器
                if (container.children.length === 0) {
                    container.remove();
                }
            }, 300); // Wait for animation to finish
        }, duration);
    }

    /**
     * UUID v4
     */
    generateUUID() {
        if (typeof crypto !== 'undefined' && crypto.randomUUID) {
            return crypto.randomUUID();
        }

        const bytes = new Uint8Array(16);
        crypto.getRandomValues(bytes);

        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;

        const hex = Array.from(bytes, b =>
            b.toString(16).padStart(2, '0')
        ).join('');

        return [
            hex.slice(0, 8),
            hex.slice(8, 12),
            hex.slice(12, 16),
            hex.slice(16, 20),
            hex.slice(20)
        ].join('-');
    }

    /**
     * 读取连接配置
     */
    loadConfig() {
        try {
            const data = localStorage.getItem(STORAGE_KEY);

            if (data) {
                return {
                    ip: JSON.parse(data).ip || '',
                    port: JSON.parse(data).port || DEFAULT_PORT,
                    autoConnect: JSON.parse(data).autoConnect !== false
                };
            }
        } catch (error) {
            console.error('Failed to read config:', error);
        }

        return {
            ip: '',
            port: DEFAULT_PORT,
            autoConnect: true
        };
    }

    /**
     * 保存连接配置
     */
    saveConfig() {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(this.config)
            );
        } catch (error) {
            console.error('Failed to save config:', error);
        }
    }

    /**
     * 获取连接状态
     */
    getConnectionStatus() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            return 'connected';
        }

        if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
            return 'connecting';
        }

        return 'disconnected';
    }

    /**
     * 创建连接弹窗
     */
    showConnectDialog() {
        if (!document || !document.body) return;

        if (this.modal) {
            this.updateModalStatus();
            return;
        }

        const overlay = document.createElement('div');

        overlay.style.cssText = `
            position: fixed;
            inset: 0;
            z-index: 999999;
            background: rgba(0,0,0,0.45);
            display: flex;
            justify-content: center;
            align-items: center;
            font-family: Arial, sans-serif;
        `;

        const panel = document.createElement('div');

        panel.style.cssText = `
            width: 420px;
            max-width: calc(100vw - 32px);
            background: white;
            border-radius: 12px;
            padding: 24px;
            box-sizing: border-box;
            box-shadow: 0 8px 35px rgba(0,0,0,0.2);
            color: #333;
        `;

        panel.innerHTML = `
            <div style="
                display:flex;
                justify-content:space-between;
                align-items:center;
                margin-bottom:24px;
            ">
                <div style="font-size:20px;font-weight:bold;">
                    ${formatMessage({
                        id: 'zeroth.connectDialog.title',
                        default: 'Robot Device Connection',
                        description: 'zeroth.connectDialog.title'
                    })}
                </div>

                <button id="zeroth-close" style="
                    border:none;
                    background:transparent;
                    font-size:25px;
                    cursor:pointer;
                    color:#777;
                ">×</button>
            </div>

            <div style="margin-bottom:16px;">
                <label style="display:block;margin-bottom:8px;">
                    ${formatMessage({
                        id: 'zeroth.connectDialog.ipLabel',
                        default: 'Device IP Address',
                        description: 'zeroth.connectDialog.ipLabel'
                    })}
                </label>

                <input id="zeroth-ip"
                    placeholder="${formatMessage({
                        id: 'zeroth.connectDialog.ipPlaceholder',
                        default: 'e.g. 192.168.20.117',
                        description: 'zeroth.connectDialog.ipPlaceholder'
                    })}"
                    style="
                        width:100%;
                        box-sizing:border-box;
                        padding:11px;
                        border:1px solid #ddd;
                        border-radius:6px;
                        font-size:14px;
                        outline:none;
                    ">
            </div>

            <div style="margin-bottom:20px;">
                <label style="display:block;margin-bottom:8px;">
                    ${formatMessage({
                        id: 'zeroth.connectDialog.portLabel',
                        default: 'Port',
                        description: 'zeroth.connectDialog.portLabel'
                    })}
                </label>

                <input id="zeroth-port"
                    value="${DEFAULT_PORT}"
                    style="
                        width:100%;
                        box-sizing:border-box;
                        padding:11px;
                        border:1px solid #ddd;
                        border-radius:6px;
                        font-size:14px;
                        outline:none;
                    ">
            </div>

            <div style="
                background:#f6f7f9;
                border-radius:7px;
                padding:13px;
                margin-bottom:20px;
            ">
                <div style="font-size:13px;color:#777;">
                    ${formatMessage({
                        id: 'zeroth.connectDialog.wsAddressLabel',
                        default: 'WebSocket Address',
                        description: 'zeroth.connectDialog.wsAddressLabel'
                    })}
                </div>

                <div id="zeroth-url"
                    style="font-size:14px;margin-top:5px;word-break:break-all;">
                    ws://IP:${DEFAULT_PORT}/ws
                </div>

                <div style="
                    margin-top:14px;
                    display:flex;
                    align-items:center;
                    gap:8px;
                ">
                    <span id="zeroth-dot" style="
                        width:9px;
                        height:9px;
                        background:#999;
                        border-radius:50%;
                    "></span>

                    <span id="zeroth-status">
                        ${formatMessage({
                            id: 'zeroth.connectDialog.statusDisconnected',
                            default: 'Disconnected',
                            description: 'zeroth.connectDialog.statusDisconnected'
                        })}
                    </span>
                </div>
            </div>

            <div id="zeroth-error" style="
                color:#e74c3c;
                font-size:13px;
                margin-bottom:12px;
                min-height:18px;
            "></div>

            <div style="display:flex;gap:12px;">
                <button id="zeroth-connect" style="
                    flex:1;
                    padding:12px;
                    border:0;
                    border-radius:7px;
                    background:#9400d3;
                    color:white;
                    font-size:14px;
                    cursor:pointer;
                ">${formatMessage({
                    id: 'zeroth.connectDialog.connectButton',
                    default: 'Connect',
                    description: 'zeroth.connectDialog.connectButton'
                })}</button>

                <button id="zeroth-disconnect" style="
                    flex:1;
                    padding:12px;
                    border:0;
                    border-radius:7px;
                    background:#e74c3c;
                    color:white;
                    font-size:14px;
                    cursor:pointer;
                ">${formatMessage({
                    id: 'zeroth.connectDialog.disconnectButton',
                    default: 'Disconnect',
                    description: 'zeroth.connectDialog.disconnectButton'
                })}</button>
            </div>
        `;

        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        this.modal = {
            overlay,
            panel
        };

        const ipInput = panel.querySelector('#zeroth-ip');
        const portInput = panel.querySelector('#zeroth-port');

        const urlText = panel.querySelector('#zeroth-url');

        ipInput.value = this.config.ip;
        portInput.value = this.config.port || DEFAULT_PORT;

        const updateURL = () => {
            const ip = ipInput.value.trim();
            const port = portInput.value.trim() || DEFAULT_PORT;

            urlText.textContent = ip
                ? `ws://${ip}:${port}/ws`
                : `ws://IP:${port}/ws`;
        };

        ipInput.addEventListener('input', updateURL);
        portInput.addEventListener('input', updateURL);

        updateURL();

        panel.querySelector('#zeroth-close').onclick = () => {
            this.closeConnectDialog();
        };

        panel.querySelector('#zeroth-connect').onclick = () => {
            const ip = ipInput.value.trim();
            const port = portInput.value.trim() || DEFAULT_PORT;

            if (!ip) {
                this.showError(formatMessage({
                    id: 'zeroth.connectDialog.errorNoIp',
                    default: 'Please enter device IP address',
                    description: 'zeroth.connectDialog.errorNoIp'
                }));
                return;
            }

            if (!/^\d+$/.test(port) ||
                Number(port) < 1 ||
                Number(port) > 65535) {
                this.showError(formatMessage({
                    id: 'zeroth.connectDialog.errorInvalidPort',
                    default: 'Please enter a valid port number',
                    description: 'zeroth.connectDialog.errorInvalidPort'
                }));
                return;
            }

            this.config.ip = ip;
            this.config.port = port;
            this.config.autoConnect = true;

            this.saveConfig();

            this.connectSocket();
        };

        panel.querySelector('#zeroth-disconnect').onclick = () => {
            this.disconnectSocket();
        };

        this.updateModalStatus();
    }

    /**
     * 关闭弹窗，不断开连接
     */
    closeConnectDialog() {
        if (this.modal) {
            this.modal.overlay.remove();
            this.modal = null;
        }
    }

    /**
     * 显示错误
     */
    showError(message) {
        if (!this.modal) return;

        this.modal.panel.querySelector(
            '#zeroth-error'
        ).textContent = message;
    }

    /**
     * 更新弹窗状态
     */
    updateModalStatus() {
        if (!this.modal) return;

        const panel = this.modal.panel;

        const status = this.getConnectionStatus();

        const statusText = panel.querySelector('#zeroth-status');
        const dot = panel.querySelector('#zeroth-dot');

        const connectButton = panel.querySelector('#zeroth-connect');
        const disconnectButton = panel.querySelector('#zeroth-disconnect');
        const errorText = panel.querySelector('#zeroth-error');

        // 把原始状态文字映射到对应的 i18n id
        let statusId = 'zeroth.connectDialog.statusDisconnected';
        let statusDefault = 'Disconnected';

        if (status === 'connected') {
            errorText.textContent = '';
            statusId = 'zeroth.connectDialog.statusConnected';
            statusDefault = 'Connected';
        } else if (status === 'connecting') {
            statusId = 'zeroth.connectDialog.statusConnecting';
            statusDefault = 'Connecting...';
        } else if (status === 'error') {
            statusId = 'zeroth.connectDialog.statusError';
            statusDefault = 'Connection Failed';
        }

        statusText.textContent = formatMessage({
            id: statusId,
            default: statusDefault,
            description: statusId
        });

        if (status === 'connected') {
            dot.style.background = '#27ae60';
            connectButton.textContent = formatMessage({
                id: 'zeroth.connectDialog.statusConnected',
                default: 'Connected',
                description: 'zeroth.connectDialog.statusConnected'
            });
            connectButton.disabled = true;
            connectButton.style.opacity = '0.6';
            disconnectButton.disabled = false;
        } else if (status === 'connecting') {
            dot.style.background = '#f39c12';
            connectButton.textContent = formatMessage({
                id: 'zeroth.connectDialog.statusConnecting',
                default: 'Connecting...',
                description: 'zeroth.connectDialog.statusConnecting'
            });
            connectButton.disabled = true;
            disconnectButton.disabled = false;
        } else {
            dot.style.background = '#e74c3c';
            connectButton.textContent = formatMessage({
                id: 'zeroth.connectDialog.connectButton',
                default: 'Connect',
                description: 'zeroth.connectDialog.connectButton'
            });
            connectButton.disabled = false;
            connectButton.style.opacity = '1';
            disconnectButton.disabled = true;
        }
    }

    /**
     * 建立 WebSocket 连接
     */
    connectSocket() {
        if (this.ws &&
            (this.ws.readyState === WebSocket.OPEN ||
             this.ws.readyState === WebSocket.CONNECTING)) {
            this.updateModalStatus();
            return;
        }

        const ip = this.config.ip;
        const port = this.config.port || DEFAULT_PORT;

        if (!ip) {
            this.showError(formatMessage({
                id: 'zeroth.connectDialog.errorNoIp',
                default: 'Please enter device IP address',
                description: 'zeroth.connectDialog.errorNoIp'
            }));
            return;
        }

        const url = `ws://${ip}:${port}/ws`;

        this.connecting = true;

        this.updateModalStatus();

        try {
            const ws = new WebSocket(url);

            this.ws = ws;

            ws.onopen = () => {
                if (this.ws !== ws) return;

                this.connected = true;
                this.connecting = false;

                console.log('Zeroth WebSocket connected:', url);

                this.updateModalStatus();

                this.startHeartbeat();

                this.fetchAndSaveAngles({ silent: true })
                    .then(() => console.log('Initial joint angles saved:', this.lastAngles))
                    .catch(err => console.warn('Failed to fetch initial angles:', err.message));
            };

            ws.onmessage = event => {
                if (this.ws !== ws) return;

                this.handleMessage(event.data);
            };

            ws.onerror = error => {
                console.error('WebSocket error:', error);

                this.showError(formatMessage({
                    id: 'zeroth.connectDialog.wsError',
                    default: 'WebSocket connection error occurred',
                    description: 'zeroth.connectDialog.wsError'
                }));

                this.updateModalStatus();
            };

            ws.onclose = event => {
                if (this.ws !== ws) return;

                this.connected = false;
                this.connecting = false;
                this.ws = null;

                this.lastAngles = null;

                this.stopHeartbeat();

                const closedErr = new Error(formatMessage({
                    id: 'zeroth.error.connectionClosed',
                    default: 'WebSocket connection closed',
                    description: 'zeroth.error.connectionClosed'
                }));

                this.rejectAllPending(closedErr);
                this.rejectAllActionWaiters(closedErr);

                console.log('WebSocket closed:', event.code);

                this.updateModalStatus();
            };

        } catch (error) {
            this.connecting = false;
            this.connected = false;

            this.showError(error.message);

            this.updateModalStatus();
        }
    }

    /**
     * 断开连接
     */
    disconnectSocket() {
        const ws = this.ws;

        if (!ws) {
            this.updateModalStatus();
            return;
        }

        this.connected = false;
        this.connecting = false;

        this.lastAngles = null;

        this.stopHeartbeat();

        const userDisErr = new Error(formatMessage({
            id: 'zeroth.error.userDisconnect',
            default: 'User disconnected',
            description: 'zeroth.error.userDisconnect'
        }));

        this.rejectAllPending(userDisErr);
        this.rejectAllActionWaiters(userDisErr);

        this.ws = null;

        if (ws.readyState === WebSocket.OPEN ||
            ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, 'User disconnect');
        }

        this.updateModalStatus();
    }

    /**
     * 弹出错误提示窗口
     */
    showErrorDialog(title, message) {
        if (typeof document === 'undefined' || !document.body) return;

        if (this.errorModal) {
            const msgEl = this.errorModal.panel.querySelector('#zeroth-err-msg');
            if (msgEl) {
                msgEl.textContent = message;
            }
            return;
        }

        const overlay = document.createElement('div');
        overlay.style.cssText = `
            position: fixed;
            inset: 0;
            z-index: 9999999;
            background: rgba(0,0,0,0.45);
            display: flex;
            justify-content: center;
            align-items: center;
            font-family: Arial, sans-serif;
        `;

        const panel = document.createElement('div');
        panel.style.cssText = `
            width: 380px;
            max-width: calc(100vw - 32px);
            background: #fff;
            border-radius: 12px;
            padding: 22px 24px;
            box-sizing: border-box;
            box-shadow: 0 8px 35px rgba(0,0,0,0.25);
            color: #333;
        `;

        const titleEl = document.createElement('div');
        titleEl.style.cssText = 'font-size:18px;font-weight:bold;color:#e74c3c;margin-bottom:12px;';
        titleEl.textContent = title || formatMessage({
            id: 'zeroth.dialog.executionError',
            default: 'Execution Error',
            description: 'zeroth.dialog.executionError'
        });

        const msgEl = document.createElement('div');
        msgEl.id = 'zeroth-err-msg';
        msgEl.style.cssText = 'font-size:14px;line-height:1.6;color:#444;margin-bottom:20px;word-break:break-word;white-space:pre-wrap;';
        msgEl.textContent = message;

        const btnWrap = document.createElement('div');
        btnWrap.style.cssText = 'display:flex;justify-content:flex-end;';

        const okBtn = document.createElement('button');
        okBtn.textContent = formatMessage({
            id: 'zeroth.dialog.ok',
            default: 'OK',
            description: 'zeroth.dialog.ok'
        });
        okBtn.style.cssText = `
            padding: 8px 22px;
            border: 0;
            border-radius: 6px;
            background: #e74c3c;
            color: #fff;
            font-size: 14px;
            cursor: pointer;
        `;
        okBtn.onclick = () => {
            overlay.remove();
            this.errorModal = null;
        };

        btnWrap.appendChild(okBtn);
        panel.appendChild(titleEl);
        panel.appendChild(msgEl);
        panel.appendChild(btnWrap);
        overlay.appendChild(panel);
        document.body.appendChild(overlay);

        this.errorModal = { overlay, panel };
    }

    /**
     * 当积木执行返回非成功状态时：停止所有程序并弹窗提示错误码/错误信息
     */
    handleBlockError(code, message) {
        const descText = code !== undefined && code !== null ? getErrorCodeDesc(code) : '';
        const desc = descText ? ` (${descText})` : '';
        const parts = [];

        const errCodePrefix = formatMessage({
            id: 'zeroth.dialog.errorCodePrefix',
            default: 'Error Code:',
            description: 'zeroth.dialog.errorCodePrefix'
        });
        const errMsgPrefix = formatMessage({
            id: 'zeroth.dialog.errorMessagePrefix',
            default: 'Error Message:',
            description: 'zeroth.dialog.errorMessagePrefix'
        });

        if (code !== undefined && code !== null) {
            parts.push(`${errCodePrefix} ${code}${desc}`);
        }
        if (message) {
            parts.push(`${errMsgPrefix} ${message}`);
        }

        const defaultDetail = formatMessage({
            id: 'zeroth.dialog.deviceNonSuccess',
            default: 'Device returned non-success status',
            description: 'zeroth.dialog.deviceNonSuccess'
        });
        const detail = parts.join('\n') || defaultDetail;

        console.error('Block execution failed, stopping all programs:', detail);

        try {
            if (this.runtime && typeof this.runtime.stopAll === 'function') {
                this.runtime.stopAll();
            }
        } catch (e) {
            console.warn('runtime.stopAll call failed:', e);
        }

        this.sendStopMotion();
        this.abortAll();

        const dialogTitle = formatMessage({
            id: 'zeroth.dialog.deviceAbnormal',
            default: 'Device Execution Error',
            description: 'zeroth.dialog.deviceAbnormal'
        });
        this.showErrorDialog(dialogTitle, detail);
    }

    /**
     * 统一发送协议请求
     */
    sendRequest(type, payload = {}, timeout = 5000, options = {}) {
        return new Promise((resolve, reject) => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                reject(new Error(formatMessage({
                    id: 'zeroth.error.deviceNotConnected',
                    default: 'Device not connected',
                    description: 'zeroth.error.deviceNotConnected'
                })));
                return;
            }

            const trace = this.generateUUID();

            const request = {
                type,
                trace,
                timestamp: Date.now(),
                payload
            };

            const expectedType = type === 'system.ping' ? 'system.pong' : type;

            const timer = setTimeout(() => {
                this.pendingRequests.delete(trace);
                reject(new Error(formatMessage({
                    id: 'zeroth.error.requestTimeout',
                    default: 'Request timeout: {type}',
                    description: 'zeroth.error.requestTimeout'
                }, { type })));
            }, timeout);

            this.pendingRequests.set(trace, {
                resolve,
                reject,
                timer,
                expectedType,
                silent: Boolean(options.silent)
            });

            try {
                const data = JSON.stringify(request);

                if (new TextEncoder().encode(data).length > 65536) {
                    clearTimeout(timer);
                    this.pendingRequests.delete(trace);
                    reject(new Error(formatMessage({
                        id: 'zeroth.error.requestTooLarge',
                        default: 'Request exceeds 64KB limit',
                        description: 'zeroth.error.requestTooLarge'
                    })));
                    return;
                }

                console.log(data);
                this.ws.send(data);
            } catch (error) {
                clearTimeout(timer);
                this.pendingRequests.delete(trace);
                reject(error);
            }
        });
    }

    /**
     * 发送运动控制或动作请求（motion.control / motion.action）
     * 返回 { trace, payload } 供阻塞等待后续状态上报使用
     */
    sendMotionRequest(type, payload = {}, timeout = 5000) {
        return new Promise((resolve, reject) => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                reject(new Error(formatMessage({
                    id: 'zeroth.error.deviceNotConnected',
                    default: 'Device not connected',
                    description: 'zeroth.error.deviceNotConnected'
                })));
                return;
            }

            const trace = this.generateUUID();

            const request = {
                type,
                trace,
                timestamp: Date.now(),
                payload
            };

            const timer = setTimeout(() => {
                this.pendingRequests.delete(trace);
                reject(new Error(formatMessage({
                    id: 'zeroth.error.requestTimeout',
                    default: 'Request timeout: {type}',
                    description: 'zeroth.error.requestTimeout'
                }, { type })));
            }, timeout);

            this.pendingRequests.set(trace, {
                resolve: resPayload => resolve({ trace, payload: resPayload }),
                reject,
                timer,
                expectedType: type,
                silent: false
            });

            try {
                const data = JSON.stringify(request);

                if (new TextEncoder().encode(data).length > 65536) {
                    clearTimeout(timer);
                    this.pendingRequests.delete(trace);
                    reject(new Error(formatMessage({
                        id: 'zeroth.error.requestTooLarge',
                        default: 'Request exceeds 64KB limit',
                        description: 'zeroth.error.requestTooLarge'
                    })));
                    return;
                }

                console.log(data);
                this.ws.send(data);
            } catch (error) {
                clearTimeout(timer);
                this.pendingRequests.delete(trace);
                reject(error);
            }
        });
    }

    /**
     * 等待指定 trace 的运动/动作终态上报（motion.control / motion.action）
     */
    waitForMotionEvent(trace, type, timeout = ACTION_EVENT_TIMEOUT) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._actionWaiters.delete(trace);
                reject(new Error(formatMessage({
                    id: 'zeroth.error.actionWaitTimeout',
                    default: 'Waiting for action completion timed out (trace: {trace})',
                    description: 'zeroth.error.actionWaitTimeout'
                }, { trace })));
            }, timeout);

            this._actionWaiters.set(trace, {
                resolve,
                reject,
                timer,
                expectedType: type
            });
        });
    }

    /**
     * 清理所有等待中的动作事件
     */
    rejectAllActionWaiters(error) {
        for (const [trace, waiter] of this._actionWaiters) {
            clearTimeout(waiter.timer);
            try {
                waiter.reject(error);
            } catch (e) {
                // ignore
            }
        }
        this._actionWaiters.clear();
    }

    /**
     * 处理服务端响应和事件
     */
    handleMessage(rawData) {
        let message;

        try {
            message = JSON.parse(rawData);
        } catch (error) {
            console.error('Invalid JSON received:', rawData);
            return;
        }

        if (!message || typeof message !== 'object') return;

        console.log(message)

        // 匹配请求响应
        if (message.trace && this.pendingRequests.has(message.trace)) {
            const pending = this.pendingRequests.get(message.trace);
            const payload = message.payload || {};

            if (message.type !== pending.expectedType) {
                console.warn('Response type mismatch:', message.type, 'expected:', pending.expectedType);
                return;
            }

            clearTimeout(pending.timer);
            this.pendingRequests.delete(message.trace);

            const isCodeSuccess = payload.code === 0;
            const isAccepted = payload.accepted !== false;

            if (isCodeSuccess && isAccepted) {
                pending.resolve(payload);
            } else {
                const errCode = payload.code;
                const errMsg = payload.message || (payload.accepted === false
                    ? formatMessage({
                        id: 'zeroth.error.commandRefused',
                        default: 'Request refused by device',
                        description: 'zeroth.error.commandRefused'
                    })
                    : formatMessage({
                        id: 'zeroth.error.unknownError',
                        default: 'Unknown error',
                        description: 'zeroth.error.unknownError'
                    }));
                const error = new Error(`Device error ${errCode}: ${errMsg}`);
                pending.reject(error);

                if (!pending.silent) {
                    this.handleBlockError(errCode, errMsg);
                }
            }

            return;
        }

        // 运动控制 / 动作状态上报（与请求同 trace、同 type）
        if (message.type === 'motion.control' || message.type === 'motion.action') {
            console.log(`${message.type} status report:`, message.payload);

            const trace = message.trace;
            const payload = message.payload || {};

            let waiter = null;
            let waiterTrace = trace;
            if (trace && this._actionWaiters.has(trace)) {
                waiter = this._actionWaiters.get(trace);
            } else if (!trace && this._actionWaiters.size === 1) {
                const [singleTrace, singleWaiter] = this._actionWaiters.entries().next().value;
                if (singleWaiter.expectedType === message.type) {
                    waiter = singleWaiter;
                    waiterTrace = singleTrace;
                }
            }

            if (waiter) {
                const status = payload.status;

                // 进行中状态继续等待
                if (
                    status === 'moving' ||
                    status === 'strafe_left' ||
                    status === 'strafe_right' ||
                    status === 'running' ||
                    status === 'pending' ||
                    status === 'started'
                ) {
                    return;
                }

                this._actionWaiters.delete(waiterTrace);
                clearTimeout(waiter.timer);

                const hasErrorMsg = Boolean(payload.err_msg);
                const isEmergencyStopped = payload.emergency_stopped === true;
                const isSuccessStatus =
                    status === 'idle' ||
                    status === 'succeeded' ||
                    status === 'completed' ||
                    status === 'done' ||
                    status === 'finished' ||
                    status === 'success';

                if (isSuccessStatus && !hasErrorMsg && !isEmergencyStopped) {
                    waiter.resolve(payload);
                } else {
                    const rawErrMsg = payload.err_msg || payload.message || status;
                    const errMsg = formatMessage({
                        id: 'zeroth.error.actionFailed',
                        default: 'Action execution failed: {message}',
                        description: 'zeroth.error.actionFailed'
                    }, { message: rawErrMsg || 'unknown' });

                    waiter.reject(new Error(errMsg));

                    if (status !== 'canceled' || hasErrorMsg || isEmergencyStopped) {
                        this.handleBlockError(payload.code, errMsg);
                    }
                }
            }

            return;
        }

        if (message.type === 'actuator.joint.event') {
            console.log('Joint execution event:', message.payload);
            return;
        }

        if (message.type === 'hardware.key.event') {
            const payload = message.payload || {};
        
            if (payload.source === 'head') {
                this.headKeyPressed = payload.pressed === true;
                console.log('Head key state:', this.headKeyPressed, payload);
            }
        
            return;
        }

        console.log('Unmatched message received:', message);
    }

    /**
     * 清理所有等待中的请求
     */
    rejectAllPending(error) {
        for (const [trace, pending] of this.pendingRequests) {
            clearTimeout(pending.timer);
            pending.reject(error);
        }

        this.pendingRequests.clear();
    }

    // ==================== 心跳机制 ====================

    startHeartbeat() {
        this.stopHeartbeat();

        this.heartbeatMissCount = 0;

        this.heartbeatTimer = setInterval(() => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                return;
            }

            this.sendRequest('system.ping', {}, 10000, { silent: true })
                .then(() => {
                    this.heartbeatMissCount = 0;
                })
                .catch(error => {
                    this.heartbeatMissCount += 1;

                    console.warn(
                        `Heartbeat missed (${this.heartbeatMissCount}/3):`,
                        error.message
                    );

                    if (this.heartbeatMissCount >= 3) {
                        console.error('Continuous 3 heartbeat failures, marking connection unavailable');

                        this.stopHeartbeat();

                        this.connected = false;
                        this.connecting = false;

                        const hbErr = new Error(formatMessage({
                            id: 'zeroth.error.heartbeatTimeout',
                            default: 'Heartbeat timed out, connection unavailable',
                            description: 'zeroth.error.heartbeatTimeout'
                        }));

                        this.rejectAllPending(hbErr);
                        this.rejectAllActionWaiters(hbErr);

                        if (this.ws) {
                            try {
                                this.ws.close(4000, 'Heartbeat timeout');
                            } catch (e) {
                                // ignore
                            }
                        }

                        this.ws = null;

                        this.lastAngles = null;

                        this.updateModalStatus();
                    }
                });
        }, 15000);
    }

    stopHeartbeat() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }

        this.heartbeatMissCount = 0;
    }

    // ==================== 设备音量获取 ====================

    async audioVolumeGet() {
        try {
            const result = await this.sendRequest(
                'audio.volume.get',
                {}
            );

            return result.volume;
        } catch (error) {
            console.error(error);
            return `Error: ${error.message}`;
        }
    }

    // ==================== 设备动作控制 ====================

    /**
     * 执行运动控制或动作并阻塞等待完成上报
     */
    async executeMotion(type, payload = {}, timeout = ACTION_EVENT_TIMEOUT) {
        const { trace, payload: responsePayload } =
            await this.sendMotionRequest(type, payload);

        if (!responsePayload || responsePayload.accepted !== true) {
            const rawMsg = (responsePayload && responsePayload.message) || 'unknown';
            const msg = formatMessage({
                id: 'zeroth.error.actionNotAccepted',
                default: 'Command refused by device ({type}): {message}',
                description: 'zeroth.error.actionNotAccepted'
            }, { type, message: rawMsg });
            this.handleBlockError(responsePayload && responsePayload.code, msg);
            throw new Error(msg);
        }

        const eventPayload = await this.waitForMotionEvent(trace, type, timeout);

        return eventPayload;
    }

    /**
     * 发送运动控制或动作，不等待完成（非阻塞）
     * 只校验 accepted=true 即返回
     */
    async sendMotionNoWait(type, payload = {}) {
        const { payload: responsePayload } =
            await this.sendMotionRequest(type, payload);

        if (!responsePayload || responsePayload.accepted !== true) {
            const rawMsg = (responsePayload && responsePayload.message) || 'unknown';
            const msg = formatMessage({
                id: 'zeroth.error.actionNotAccepted',
                default: 'Command refused by device ({type}): {message}',
                description: 'zeroth.error.actionNotAccepted'
            }, { type, message: rawMsg });
            this.handleBlockError(responsePayload && responsePayload.code, msg);
            throw new Error(msg);
        }

        return true;
    }

    /**
     * 站起动作
     */
    async actionStandUp() {
        try {
            await this.executeMotion('motion.action', {
                operation: 'start',
                action: 'stand_up'
            });
            return formatMessage({
                id: 'zeroth.msg.actionCompleted',
                default: 'Action completed',
                description: 'zeroth.msg.actionCompleted'
            });
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 前进/后退
     * 新协议 motion.control (operation: move) 使用 linear_x、angular_z、duration_ms
     * @param {object} args
     * @param {string} args.DIRECTION forward | backward
     * @param {number} args.SPEED 速度 (m/s)
     * @param {number} args.DURATION 持续时间 (ms)
     * @param {boolean} block true=阻塞到动作完成，false=发送后立即返回
     */
    async actionMove(args, block) {
        const direction = args.DIRECTION;
        const speed = Math.abs(Number(args.SPEED));
        const duration = Math.round(Number(args.DURATION));

        if (direction !== 'forward' && direction !== 'backward') {
            return formatMessage({
                id: 'zeroth.error.unknownDirection',
                default: 'Error: Unknown direction {direction}',
                description: 'zeroth.error.unknownDirection'
            }, { direction });
        }

        if (!Number.isFinite(speed) || speed <= 0) {
            return formatMessage({
                id: 'zeroth.error.invalidSpeed',
                default: 'Speed must be a valid number greater than 0',
                description: 'zeroth.error.invalidSpeed'
            });
        }

        if (!Number.isFinite(duration) || duration < 1 || duration > 2147483647) {
            return formatMessage({
                id: 'zeroth.error.invalidDuration',
                default: 'Duration must be between 1 and 2147483647 ms',
                description: 'zeroth.error.invalidDuration'
            });
        }

        const linearX = direction === 'forward' ? speed : -speed;
        const payload = {
            operation: 'move',
            linear_x: linearX,
            angular_z: 0,
            duration_ms: duration
        };

        try {
            if (block) {
                const waitTimeout = Math.max(ACTION_EVENT_TIMEOUT, duration + 10000);
                await this.executeMotion('motion.control', payload, waitTimeout);
                return formatMessage({
                    id: 'zeroth.msg.actionCompleted',
                    default: 'Action completed',
                    description: 'zeroth.msg.actionCompleted'
                });
            } else {
                await this.sendMotionNoWait('motion.control', payload);
                return formatMessage({
                    id: 'zeroth.msg.actionSent',
                    default: 'Action sent',
                    description: 'zeroth.msg.actionSent'
                });
            }
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 左移/右移（双足横移）
     */
    async actionStrafe(args, block) {
        const direction = args.DIRECTION;
        const duration = Math.round(Number(args.DURATION));

        if (direction !== 'left' && direction !== 'right') {
            return formatMessage({
                id: 'zeroth.error.unknownDirection',
                default: 'Error: Unknown direction {direction}',
                description: 'zeroth.error.unknownDirection'
            }, { direction });
        }

        if (!Number.isFinite(duration) || duration < 1 || duration > 2147483647) {
            return formatMessage({
                id: 'zeroth.error.invalidDuration',
                default: 'Duration must be between 1 and 2147483647 ms',
                description: 'zeroth.error.invalidDuration'
            });
        }

        const payload = {
            operation: 'strafe',
            direction,
            duration_ms: duration
        };

        try {
            if (block) {
                const waitTimeout = Math.max(ACTION_EVENT_TIMEOUT, duration + 10000);
                await this.executeMotion('motion.control', payload, waitTimeout);
                return formatMessage({
                    id: 'zeroth.msg.actionCompleted',
                    default: 'Action completed',
                    description: 'zeroth.msg.actionCompleted'
                });
            } else {
                await this.sendMotionNoWait('motion.control', payload);
                return formatMessage({
                    id: 'zeroth.msg.actionSent',
                    default: 'Action sent',
                    description: 'zeroth.msg.actionSent'
                });
            }
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 原地左转/右转
     * 新协议 motion.action (operation: start, action: rotate)，左转正角度，右转负角度
     */
    async actionSpin(args, block) {
        const direction = args.DIRECTION;
        const angle = Number(args.ANGLE);

        if (direction !== 'left' && direction !== 'right') {
            return formatMessage({
                id: 'zeroth.error.unknownDirection',
                default: 'Error: Unknown direction {direction}',
                description: 'zeroth.error.unknownDirection'
            }, { direction });
        }

        if (!Number.isFinite(angle) || angle < 1 || angle > 180) {
            return formatMessage({
                id: 'zeroth.error.invalidAngleRange',
                default: 'Angle must be between 1 and 180 degrees',
                description: 'zeroth.error.invalidAngleRange'
            });
        }

        const angleDeg = direction === 'left' ? angle : -angle;
        const payload = {
            operation: 'start',
            action: 'rotate',
            angle_deg: angleDeg,
            timeout_ms: 15000
        };

        try {
            if (block) {
                await this.executeMotion('motion.action', payload);
                return formatMessage({
                    id: 'zeroth.msg.actionCompleted',
                    default: 'Action completed',
                    description: 'zeroth.msg.actionCompleted'
                });
            } else {
                await this.sendMotionNoWait('motion.action', payload);
                return formatMessage({
                    id: 'zeroth.msg.actionSent',
                    default: 'Action sent',
                    description: 'zeroth.msg.actionSent'
                });
            }
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 向前行进并左转/右转
     * 新协议 motion.control (operation: move) 参数 linear_x、angular_z、duration_ms
     * @param {object} args
     * @param {string} args.DIRECTION left | right
     * @param {number} args.LINEAR_SPEED 线速度 (m/s)
     * @param {number} args.ANGULAR_SPEED 角速度 (度/秒)
     * @param {number} args.DURATION 持续时间 (ms)
     * @param {boolean} block true=阻塞到动作完成，false=发送后立即返回
     */
    async actionTurn(args, block) {
        const direction = args.DIRECTION;
        const linearSpeed = Number(args.LINEAR_SPEED);
        const angularSpeed = Math.abs(Number(args.ANGULAR_SPEED));
        const duration = Math.round(Number(args.DURATION));

        if (direction !== 'left' && direction !== 'right') {
            return formatMessage({
                id: 'zeroth.error.unknownDirection',
                default: 'Error: Unknown direction {direction}',
                description: 'zeroth.error.unknownDirection'
            }, { direction });
        }

        if (!Number.isFinite(linearSpeed)) {
            return formatMessage({
                id: 'zeroth.error.invalidLinearSpeed',
                default: 'Linear speed must be a valid number',
                description: 'zeroth.error.invalidLinearSpeed'
            });
        }

        if (!Number.isFinite(angularSpeed) || angularSpeed <= 0) {
            return formatMessage({
                id: 'zeroth.error.invalidAngularSpeed',
                default: 'Angular speed must be a valid number greater than 0',
                description: 'zeroth.error.invalidAngularSpeed'
            });
        }

        if (!Number.isFinite(duration) || duration < 1 || duration > 2147483647) {
            return formatMessage({
                id: 'zeroth.error.invalidDuration',
                default: 'Duration must be between 1 and 2147483647 ms',
                description: 'zeroth.error.invalidDuration'
            });
        }

        const angularZ = direction === 'left' ? angularSpeed : -angularSpeed;
        const payload = {
            operation: 'move',
            linear_x: linearSpeed,
            angular_z: angularZ,
            duration_ms: duration
        };

        try {
            if (block) {
                const waitTimeout = Math.max(ACTION_EVENT_TIMEOUT, duration + 10000);
                await this.executeMotion('motion.control', payload, waitTimeout);
                return formatMessage({
                    id: 'zeroth.msg.actionCompleted',
                    default: 'Action completed',
                    description: 'zeroth.msg.actionCompleted'
                });
            } else {
                await this.sendMotionNoWait('motion.control', payload);
                return formatMessage({
                    id: 'zeroth.msg.actionSent',
                    default: 'Action sent',
                    description: 'zeroth.msg.actionSent'
                });
            }
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 停止运动
     */
    async actionStop() {
        try {
            await this.sendMotionNoWait('motion.control', { operation: 'stop' });
            return formatMessage({
                id: 'zeroth.msg.stopped',
                default: 'Stopped',
                description: 'zeroth.msg.stopped'
            });
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 持续运动（最大时间 2147483647 ms，非阻塞，可通过停止运动积木停止）
     */
    async actionMoveContinuous(args) {
        const direction = args.DIRECTION;
        const maxDuration = 2147483647;
        let payload;

        switch (direction) {
            case 'forward':
                payload = {
                    operation: 'move',
                    linear_x: 0.08,
                    angular_z: 0,
                    duration_ms: maxDuration
                };
                break;
            case 'backward':
                payload = {
                    operation: 'move',
                    linear_x: -0.06,
                    angular_z: 0,
                    duration_ms: maxDuration
                };
                break;
            case 'turn_left':
                payload = {
                    operation: 'move',
                    linear_x: 0.015,
                    angular_z: 8,
                    duration_ms: maxDuration
                };
                break;
            case 'turn_right':
                payload = {
                    operation: 'move',
                    linear_x: 0.015,
                    angular_z: -8,
                    duration_ms: maxDuration
                };
                break;
            case 'strafe_left':
                payload = {
                    operation: 'strafe',
                    direction: 'left',
                    duration_ms: maxDuration
                };
                break;
            case 'strafe_right':
                payload = {
                    operation: 'strafe',
                    direction: 'right',
                    duration_ms: maxDuration
                };
                break;
            default:
                return formatMessage({
                    id: 'zeroth.error.unknownDirection',
                    default: 'Error: Unknown direction {direction}',
                    description: 'zeroth.error.unknownDirection'
                }, { direction });
        }

        try {
            await this.sendMotionNoWait('motion.control', payload);
            return formatMessage({
                id: 'zeroth.msg.continuousMoveStarted',
                default: 'Continuous movement started',
                description: 'zeroth.msg.continuousMoveStarted'
            });
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    async actuatorStatus() {
        try {
            const result = await this.sendRequest(
                'actuator.status.get',
                {}
            );

            this.lastStatus = result.status;

            return JSON.stringify(
                result.status.map((value, index) => ({
                    joint: JOINTS[index],
                    code: value,
                    status: getJointStatusDesc(value)
                }))
            );
        } catch (error) {
            console.error(error);
            return `Error: ${error.message}`;
        }
    }

    /**
     * 获取全部关节角度并保存到 this.lastAngles
     */
    async fetchAndSaveAngles(options = {}) {
        const result = await this.sendRequest(
            'actuator.angle.get',
            {},
            5000,
            options
        );

        if (!Array.isArray(result.angle) ||
            result.angle.length !== JOINTS.length) {
            throw new Error(formatMessage({
                id: 'zeroth.error.angleDataInvalid',
                default: 'Invalid angle data format received from device',
                description: 'zeroth.error.angleDataInvalid'
            }));
        }

        this.lastAngles = result.angle;

        return this.lastAngles;
    }

    async actuatorAngle() {
        try {
            const angles = await this.fetchAndSaveAngles();

            return JSON.stringify(
                angles.map((value, index) => ({
                    joint: JOINTS[index],
                    angle: value
                }))
            );
        } catch (error) {
            console.error(error);
            return `Error: ${error.message}`;
        }
    }

    async getJointStatus(args) {
        const joint = args.JOINT;

        try {
            const result = await this.sendRequest(
                'actuator.status.get',
                {}
            );

            this.lastStatus = result.status;

            const index = JOINTS.indexOf(joint);

            if (index < 0 || index >= result.status.length) {
                return formatMessage({
                    id: 'zeroth.error.unknownJoint',
                    default: 'Unknown joint: {joint}',
                    description: 'zeroth.error.unknownJoint'
                }, { joint });
            }

            const value = result.status[index];

            return getJointStatusDesc(value);
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    /**
     * 获取单个关节角度
     */
    async getJointAngle(args) {
        const joint = args.JOINT;
        const index = JOINTS.indexOf(joint);

        if (index < 0) {
            return formatMessage({
                id: 'zeroth.error.unknownJoint',
                default: 'Unknown joint: {joint}',
                description: 'zeroth.error.unknownJoint'
            }, { joint });
        }

        try {
            const angles = await this.fetchAndSaveAngles();

            return angles[index];
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }
    /**
     * 获取上半身所有关节度数
     */
    async getJointAnglearm(){
        try {
            const angles = await this.fetchAndSaveAngles();

            const result = angles.slice(0, 8)
                .filter((_, index) => index !== 3 && index !== 7)
                .map(Math.trunc);
            return result;
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    isHeadKeyPressed() {
        return this.headKeyPressed;
    }

    /**
     * 设置单个关节角度（包含度数范围.png极限范围检查与防跌倒delta限制）
     */
    setJointAngle(args) {
        const token = this._abortToken;

        const run = async () => {
            if (this.isAborted(token)) {
                return formatMessage({
                    id: 'zeroth.msg.stopped',
                    default: 'Stopped',
                    description: 'zeroth.msg.stopped'
                });
            }

            const joint = args.JOINT;
            const angle = Number(args.ANGLE);

            if (!Number.isFinite(angle)) {
                return formatMessage({
                    id: 'zeroth.error.angleMustBeNumber',
                    default: 'Error: Angle must be a valid number',
                    description: 'zeroth.error.angleMustBeNumber'
                });
            }

            const index = JOINTS.indexOf(joint);

            if (index < 0) {
                return formatMessage({
                    id: 'zeroth.error.unknownJoint',
                    default: 'Unknown joint: {joint}',
                    description: 'zeroth.error.unknownJoint'
                }, { joint });
            }

            // 检查是否在舵机允许的角度极限范围内 (度数范围.png，由全局变量 ENABLE_JOINT_ANGLE_LIMIT_CHECK 控制是否启用)
            const shouldCheckLimit = (typeof window !== 'undefined' && typeof window.ENABLE_JOINT_ANGLE_LIMIT_CHECK === 'boolean')
                ? window.ENABLE_JOINT_ANGLE_LIMIT_CHECK
                : ENABLE_JOINT_ANGLE_LIMIT_CHECK;

            if (shouldCheckLimit) {
                const limit = JOINT_ANGLE_LIMITS[joint];
                if (limit) {
                    const [minDeg, maxDeg] = limit;
                    if (angle < minDeg || angle > maxDeg) {
                        const errorMsg = formatMessage({
                            id: 'zeroth.error.jointAngleOutOfRange',
                            default: 'Joint {joint} angle {angle}° is out of valid range [{min}°, {max}°]',
                            description: 'zeroth.error.jointAngleOutOfRange'
                        }, {
                            joint,
                            angle,
                            min: minDeg,
                            max: maxDeg
                        });

                        this.handleBlockError(1004, errorMsg);
                        return errorMsg;
                    }
                }
            }

            try {
                const currentAngles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }

                if (this.isLowerBodyJoint(joint)) {
                    const current = currentAngles[index];

                    if (!Number.isFinite(current)) {
                        return formatMessage({
                            id: 'zeroth.error.cannotReadAngle',
                            default: 'Error: Cannot read current angle of joint {joint}',
                            description: 'zeroth.error.cannotReadAngle'
                        }, { joint });
                    }

                    if (Math.abs(angle - current) > MAX_LOWER_BODY_DELTA) {
                        const message = formatMessage({
                            id: 'zeroth.error.lowerBodyDeltaExceeded',
                            default: 'Angle change cannot exceed {maxDelta}° ({joint} current: {current}°, target: {target}°)',
                            description: 'zeroth.error.lowerBodyDeltaExceeded'
                        }, {
                            maxDelta: MAX_LOWER_BODY_DELTA,
                            joint,
                            current,
                            target: angle
                        });

                        this.showToast(message);
                        this.handleBlockError(1004, message);

                        return formatMessage({
                            id: 'zeroth.msg.stopped',
                            default: 'Stopped',
                            description: 'zeroth.msg.stopped'
                        });
                    }
                }

                const angles = currentAngles.slice();
                angles[index] = angle;

                for (const i of RESERVED_GRIPPER_INDEXES) {
                    angles[i] = 0;
                }

                const result = await this.sendRequest(
                    'actuator.angle.set',
                    {
                        angle: angles
                    }
                );

                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }

                if (result.accepted !== true) {
                    const errMsg = result.message || formatMessage({
                        id: 'zeroth.error.commandRefused',
                        default: 'Request refused by device',
                        description: 'zeroth.error.commandRefused'
                    });
                    this.handleBlockError(result.code, errMsg);
                    return errMsg;
                }

                await this.waitUntilJointReached(index, angle, 5, 200, 30000, token);

                return formatMessage({
                    id: 'zeroth.msg.commandAccepted',
                    default: 'Command accepted',
                    description: 'zeroth.msg.commandAccepted'
                });
            } catch (error) {
                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }
                return `Error: ${error.message}`;
            }
        };

        const queued = this._angleSetQueue.then(run, run);
        this._angleSetQueue = queued.catch(() => {});
        return queued;
    }

    /**
     * 轮询读取全部关节角度，直到目标关节的角度与目标值相差 ≤ tolerance 度
     */
    async waitUntilJointReached(
        jointIndex,
        targetAngle,
        tolerance = 3,
        pollInterval = 200,
        maxWait = 30000,
        token
    ) {
        const startTime = Date.now();

        while (true) {
            if (this.isAborted(token)) {
                return;
            }

            if (Date.now() - startTime > maxWait) {
                throw new Error(formatMessage({
                    id: 'zeroth.error.waitAngleTimeout',
                    default: 'Timed out waiting for joint to reach target angle (target {target}°, tolerance ±{tolerance}°)',
                    description: 'zeroth.error.waitAngleTimeout'
                }, { target: targetAngle, tolerance }));
            }

            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                throw new Error(formatMessage({
                    id: 'zeroth.error.connectionClosed',
                    default: 'WebSocket connection closed',
                    description: 'zeroth.error.connectionClosed'
                }));
            }

            try {
                const angles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return;
                }

                const current = angles[jointIndex];

                if (Number.isFinite(current) &&
                    Math.abs(current - targetAngle) <= tolerance) {
                    return;
                }
            } catch (error) {
                if (this.isAborted(token)) {
                    return;
                }
                console.warn('Polling joint angle failed, will retry:', error.message);
            }

            await new Promise(resolve => setTimeout(resolve, pollInterval));
        }
    }

    /**
     * 轮询读取全部关节角度，直到所有指定目标关节的角度与目标值相差均 ≤ tolerance 度
     */
    async waitUntilJointsReached(
        targets,
        tolerance = 5,
        pollInterval = 200,
        maxWait = 30000,
        token
    ) {
        const startTime = Date.now();

        while (true) {
            if (this.isAborted(token)) {
                return;
            }

            if (Date.now() - startTime > maxWait) {
                throw new Error(formatMessage({
                    id: 'zeroth.error.waitUpperBodyTimeout',
                    default: 'Timed out waiting for upper body joints to reach target angles',
                    description: 'zeroth.error.waitUpperBodyTimeout'
                }));
            }

            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                throw new Error(formatMessage({
                    id: 'zeroth.error.connectionClosed',
                    default: 'WebSocket connection closed',
                    description: 'zeroth.error.connectionClosed'
                }));
            }

            try {
                const angles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return;
                }

                const allReached = targets.every(t => {
                    const current = angles[t.index];
                    return Number.isFinite(current) && Math.abs(current - t.angle) <= tolerance;
                });

                if (allReached) {
                    return;
                }
            } catch (error) {
                if (this.isAborted(token)) {
                    return;
                }
                console.warn('Polling joint angles failed, will retry:', error.message);
            }

            await new Promise(resolve => setTimeout(resolve, pollInterval));
        }
    }

    /**
     * 同时设置所有上半身（手臂）舵机角度
     * 下半身角度保持当前实时获取的度数
     * 根据全局变量 ENABLE_JOINT_ANGLE_LIMIT_CHECK 控制是否检查度数范围
     */
    setUpperBodyJointAngles(args) {
        const token = this._abortToken;

        const run = async () => {
            if (this.isAborted(token)) {
                return formatMessage({
                    id: 'zeroth.msg.stopped',
                    default: 'Stopped',
                    description: 'zeroth.msg.stopped'
                });
            }

            const jointSlots = [
                { joint: args.JOINT1, angleRaw: args.ANGLE1 },
                { joint: args.JOINT2, angleRaw: args.ANGLE2 },
                { joint: args.JOINT3, angleRaw: args.ANGLE3 },
                { joint: args.JOINT4, angleRaw: args.ANGLE4 },
                { joint: args.JOINT5, angleRaw: args.ANGLE5 },
                { joint: args.JOINT6, angleRaw: args.ANGLE6 }
            ];

            const targets = [];
            for (let i = 0; i < jointSlots.length; i++) {
                const { joint, angleRaw } = jointSlots[i];
                const angle = Number(angleRaw);

                if (!Number.isFinite(angle)) {
                    return formatMessage({
                        id: 'zeroth.error.angleMustBeNumber',
                        default: 'Error: Angle must be a valid number',
                        description: 'zeroth.error.angleMustBeNumber'
                    });
                }

                const index = JOINTS.indexOf(joint);
                if (index < 0) {
                    return formatMessage({
                        id: 'zeroth.error.unknownJoint',
                        default: 'Unknown joint: {joint}',
                        description: 'zeroth.error.unknownJoint'
                    }, { joint });
                }

                targets.push({ joint, index, angle });
            }

            // 检查是否在舵机允许的角度极限范围内 (度数范围.png，由全局变量 ENABLE_JOINT_ANGLE_LIMIT_CHECK 控制是否启用)
            const shouldCheckLimit = (typeof window !== 'undefined' && typeof window.ENABLE_JOINT_ANGLE_LIMIT_CHECK === 'boolean')
                ? window.ENABLE_JOINT_ANGLE_LIMIT_CHECK
                : ENABLE_JOINT_ANGLE_LIMIT_CHECK;

            if (shouldCheckLimit) {
                for (const t of targets) {
                    const limit = JOINT_ANGLE_LIMITS[t.joint];
                    if (limit) {
                        const [minDeg, maxDeg] = limit;
                        if (t.angle < minDeg || t.angle > maxDeg) {
                            const errorMsg = formatMessage({
                                id: 'zeroth.error.jointAngleOutOfRange',
                                default: 'Joint {joint} angle {angle}° is out of valid range [{min}°, {max}°]',
                                description: 'zeroth.error.jointAngleOutOfRange'
                            }, {
                                joint: t.joint,
                                angle: t.angle,
                                min: minDeg,
                                max: maxDeg
                            });

                            this.handleBlockError(1004, errorMsg);
                            return errorMsg;
                        }
                    }
                }
            }

            try {
                // 下半身度数使用实时获取的度数
                const currentAngles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }

                // 兜底检查：若包含下半身关节则检查防跌倒 delta 限制
                for (const t of targets) {
                    if (this.isLowerBodyJoint(t.joint)) {
                        const current = currentAngles[t.index];
                        if (!Number.isFinite(current)) {
                            return formatMessage({
                                id: 'zeroth.error.cannotReadAngle',
                                default: 'Error: Cannot read current angle of joint {joint}',
                                description: 'zeroth.error.cannotReadAngle'
                            }, { joint: t.joint });
                        }
                        if (Math.abs(t.angle - current) > MAX_LOWER_BODY_DELTA) {
                            const message = formatMessage({
                                id: 'zeroth.error.lowerBodyDeltaExceeded',
                                default: 'Angle change cannot exceed {maxDelta}° ({joint} current: {current}°, target: {target}°)',
                                description: 'zeroth.error.lowerBodyDeltaExceeded'
                            }, {
                                maxDelta: MAX_LOWER_BODY_DELTA,
                                joint: t.joint,
                                current,
                                target: t.angle
                            });

                            this.showToast(message);
                            this.handleBlockError(1004, message);
                            return formatMessage({
                                id: 'zeroth.msg.stopped',
                                default: 'Stopped',
                                description: 'zeroth.msg.stopped'
                            });
                        }
                    }
                }

                const angles = currentAngles.slice();
                for (const t of targets) {
                    angles[t.index] = t.angle;
                }

                for (const i of RESERVED_GRIPPER_INDEXES) {
                    angles[i] = 0;
                }

                const result = await this.sendRequest(
                    'actuator.angle.set',
                    {
                        angle: angles
                    }
                );

                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }

                if (result.accepted !== true) {
                    const errMsg = result.message || formatMessage({
                        id: 'zeroth.error.commandRefused',
                        default: 'Request refused by device',
                        description: 'zeroth.error.commandRefused'
                    });
                    this.handleBlockError(result.code, errMsg);
                    return errMsg;
                }

                await this.waitUntilJointsReached(targets, 5, 200, 30000, token);

                return formatMessage({
                    id: 'zeroth.msg.commandAccepted',
                    default: 'Command accepted',
                    description: 'zeroth.msg.commandAccepted'
                });
            } catch (error) {
                if (this.isAborted(token)) {
                    return formatMessage({
                        id: 'zeroth.msg.stopped',
                        default: 'Stopped',
                        description: 'zeroth.msg.stopped'
                    });
                }
                return `Error: ${error.message}`;
            }
        };

        const queued = this._angleSetQueue.then(run, run);
        this._angleSetQueue = queued.catch(() => {});
        return queued;
    }

    /**
     * 按 getJointAnglearm 的顺序设置上半身角度，接受数组或逗号分隔的字符串。
     * 复用原有设置逻辑，实时读取下半身角度、将夹爪占位置零并等待到位。
     */
    setUpperBodyJointAnglesFromList(args) {
        let values = args.ANGLES;

        if (typeof values === 'string') {
            const text = values.trim();
            try {
                values = text.startsWith('[') ? JSON.parse(text) : text.split(',');
            } catch (error) {
                values = null;
            }
        }

        if (!Array.isArray(values) || values.length !== UPPER_BODY_JOINTS.length) {
            return formatMessage({
                id: 'zeroth.error.upperBodyAngleListInvalid',
                default: 'Error: Provide exactly six upper body angles as an array or a comma-separated string',
                description: 'zeroth.error.upperBodyAngleListInvalid'
            });
        }

        const angles = Array.from(values, value => {
            if (typeof value !== 'number' &&
                (typeof value !== 'string' || value.trim() === '')) {
                return NaN;
            }
            return Number(value);
        });

        if (!angles.every(Number.isFinite)) {
            return formatMessage({
                id: 'zeroth.error.angleMustBeNumber',
                default: 'Error: Angle must be a valid number',
                description: 'zeroth.error.angleMustBeNumber'
            });
        }

        const jointArgs = {};
        UPPER_BODY_JOINTS.forEach((joint, index) => {
            jointArgs[`JOINT${index + 1}`] = joint;
            jointArgs[`ANGLE${index + 1}`] = angles[index];
        });

        return this.setUpperBodyJointAngles(jointArgs);
    }

    async emojiGet() {
        try {
            const result = await this.sendRequest(
                'lcd.emoji.get',
                {}
            );

            this.lastEmoji = result.index;

            return result.index;
        } catch (error) {
            console.error(error);
            return -1;
        }
    }

    async emojiSet(args) {
        const index = Number(args.INDEX);

        if (!Number.isInteger(index) || index < 0 || index > 71) {
            return formatMessage({
                id: 'zeroth.error.emojiRange',
                default: 'Emoji number must be between 0 and 71',
                description: 'zeroth.error.emojiRange'
            });
        }

        try {
            const result = await this.sendRequest(
                'lcd.emoji.set',
                {
                    index
                }
            );

            if (result.accepted !== true) {
                const errMsg = result.message || formatMessage({
                    id: 'zeroth.error.emojiRefused',
                    default: 'Device refused emoji setting',
                    description: 'zeroth.error.emojiRefused'
                });
                this.handleBlockError(result.code, errMsg);
                return errMsg;
            }

            return formatMessage({
                id: 'zeroth.msg.emojiAccepted',
                default: 'Emoji setting accepted',
                description: 'zeroth.msg.emojiAccepted'
            });
        } catch (error) {
            return `Error: ${error.message}`;
        }
    }

    getJointMenu() {
        return JOINTS.map(joint => ({
            text: formatMessage({
                id: `zeroth.joint.${joint}`,
                default: joint,
                description: `zeroth.joint.${joint}`
            }),
            value: joint
        }));
    }

    getUpperBodyJointMenu() {
        return UPPER_BODY_JOINTS.map(joint => ({
            text: formatMessage({
                id: `zeroth.joint.${joint}`,
                default: joint,
                description: `zeroth.joint.${joint}`
            }),
            value: joint
        }));
    }

    // ==================== 方向菜单 ====================

    getMoveMenu() {
        return [
            {
                text: formatMessage({
                    id: 'zeroth.direction.forward',
                    default: 'forward',
                    description: 'zeroth.direction.forward'
                }),
                value: 'forward'
            },
            {
                text: formatMessage({
                    id: 'zeroth.direction.backward',
                    default: 'backward',
                    description: 'zeroth.direction.backward'
                }),
                value: 'backward'
            }
        ];
    }

    getStrafeMenu() {
        return [
            {
                text: formatMessage({
                    id: 'zeroth.direction.left',
                    default: 'left',
                    description: 'zeroth.direction.left'
                }),
                value: 'left'
            },
            {
                text: formatMessage({
                    id: 'zeroth.direction.right',
                    default: 'right',
                    description: 'zeroth.direction.right'
                }),
                value: 'right'
            }
        ];
    }

    getSpinMenu() {
        return [
            {
                text: formatMessage({
                    id: 'zeroth.direction.spinLeft',
                    default: 'turn left in place',
                    description: 'zeroth.direction.spinLeft'
                }),
                value: 'left'
            },
            {
                text: formatMessage({
                    id: 'zeroth.direction.spinRight',
                    default: 'turn right in place',
                    description: 'zeroth.direction.spinRight'
                }),
                value: 'right'
            }
        ];
    }

    getTurnMenu() {
        return [
            {
                text: formatMessage({
                    id: 'zeroth.direction.turnLeft',
                    default: 'walk forward and turn left',
                    description: 'zeroth.direction.turnLeft'
                }),
                value: 'left'
            },
            {
                text: formatMessage({
                    id: 'zeroth.direction.turnRight',
                    default: 'walk forward and turn right',
                    description: 'zeroth.direction.turnRight'
                }),
                value: 'right'
            }
        ];
    }

    getContinuousDirMenu() {
        return [
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.forward',
                    default: 'forward',
                    description: 'zeroth.continuousDir.forward'
                }),
                value: 'forward'
            },
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.backward',
                    default: 'backward',
                    description: 'zeroth.continuousDir.backward'
                }),
                value: 'backward'
            },
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.turnLeft',
                    default: 'turn left',
                    description: 'zeroth.continuousDir.turnLeft'
                }),
                value: 'turn_left'
            },
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.turnRight',
                    default: 'turn right',
                    description: 'zeroth.continuousDir.turnRight'
                }),
                value: 'turn_right'
            },
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.strafeLeft',
                    default: 'strafe left',
                    description: 'zeroth.continuousDir.strafeLeft'
                }),
                value: 'strafe_left'
            },
            {
                text: formatMessage({
                    id: 'zeroth.continuousDir.strafeRight',
                    default: 'strafe right',
                    description: 'zeroth.continuousDir.strafeRight'
                }),
                value: 'strafe_right'
            }
        ];
    }

    getInfo() {
        return {
            id: 'zeroth',

            name: formatMessage({
                id: 'zeroth.name',
                default: 'Zeroth Robot',
                description: 'zeroth.name'
            }),

            color1: '#9400d3',
            color2: '#8000b8',
            color3: '#7000a0',

            blocks: [
                {
                    func: 'connect',
                    blockType: BlockType.BUTTON,
                    text: formatMessage({
                        id: 'zeroth.block.connect',
                        default: 'Connect Device',
                        description: 'zeroth.block.connect'
                    })
                },

                {
                    blockType: BlockType.LABEL,
                    text: formatMessage({
                        id: 'zeroth.label.actuator',
                        default: 'Actuator',
                        description: 'zeroth.label.actuator'
                    }),
                },

                {
                    opcode: 'setJointAngle',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.setJointAngle',
                        default: 'Set [JOINT] angle to [ANGLE] degrees',
                        description: 'zeroth.block.setJointAngle'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        JOINT: {
                            type: ArgumentType.STRING,
                            menu: 'JOINT_MENU',
                            defaultValue: 'left_shoulder_pitch'
                        },
                        ANGLE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        }
                    }
                },
                {
                    opcode: 'setUpperBodyJointAngles',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.setUpperBodyJointAngles',
                        default: 'Set upper body joints [JOINT1] [ANGLE1]° [JOINT2] [ANGLE2]° [JOINT3] [ANGLE3]° [JOINT4] [ANGLE4]° [JOINT5] [ANGLE5]° [JOINT6] [ANGLE6]°',
                        description: 'zeroth.block.setUpperBodyJointAngles'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        JOINT1: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'left_shoulder_pitch'
                        },
                        ANGLE1: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        },
                        JOINT2: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'left_shoulder_yaw'
                        },
                        ANGLE2: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        },
                        JOINT3: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'left_elbow_yaw'
                        },
                        ANGLE3: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        },
                        JOINT4: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'right_shoulder_pitch'
                        },
                        ANGLE4: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        },
                        JOINT5: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'right_shoulder_yaw'
                        },
                        ANGLE5: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        },
                        JOINT6: {
                            type: ArgumentType.STRING,
                            menu: 'UPPER_BODY_JOINT_MENU',
                            defaultValue: 'right_elbow_yaw'
                        },
                        ANGLE6: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0
                        }
                    }
                },
                {
                    opcode: 'setUpperBodyJointAnglesFromList',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.setUpperBodyJointAnglesFromList',
                        default: 'Set upper body angles [ANGLES]',
                        description: 'zeroth.block.setUpperBodyJointAnglesFromList'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        ANGLES: {
                            type: ArgumentType.STRING,
                            defaultValue: '0,0,0,0,0,0'
                        }
                    }
                },
                {
                    opcode: 'emojiSet',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.emojiSet',
                        default: 'Set emoji number [INDEX]',
                        description: 'zeroth.block.emojiSet'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        INDEX: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1
                        }
                    }
                },
                {
                    opcode: 'actionStandUp',
                    blockType: BlockType.COMMAND,
                    blockIconURI: blockico,
                    text: formatMessage({
                        id: 'zeroth.block.actionStandUp',
                        default: 'Stand Up',
                        description: 'zeroth.block.actionStandUp'
                    })
                },

                // ===== 停止运动 =====
                {
                    opcode: 'actionStop',
                    blockType: BlockType.COMMAND,
                    blockIconURI: blockico,
                    text: formatMessage({
                        id: 'zeroth.block.actionStop',
                        default: 'Stop Motion',
                        description: 'zeroth.block.actionStop'
                    })
                },

                // ===== 持续运动（最大时间，非阻塞） =====
                {
                    opcode: 'actionMoveContinuous',
                    blockType: BlockType.COMMAND,
                    blockIconURI: blockico,
                    text: formatMessage({
                        id: 'zeroth.block.actionMoveContinuous',
                        default: 'Keep [DIRECTION]',
                        description: 'zeroth.block.actionMoveContinuous'
                    }),
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'CONTINUOUS_DIR_MENU',
                            defaultValue: 'forward'
                        }
                    }
                },

                // ===== 前进/后退：阻塞版 =====
                {
                    opcode: 'actionMoveBlocking',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionMoveSpeedDurationBlocking',
                        default: '[DIRECTION] at speed [SPEED] m/s for [DURATION] ms until finished',
                        description: 'zeroth.block.actionMoveSpeedDurationBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'MOVE_MENU',
                            defaultValue: 'forward'
                        },
                        SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.08
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 2000
                        }
                    }
                },
                // ===== 前进/后退：非阻塞版 =====
                {
                    opcode: 'actionMoveNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionMoveSpeedDurationNoWait',
                        default: '[DIRECTION] at speed [SPEED] m/s for [DURATION] ms',
                        description: 'zeroth.block.actionMoveSpeedDurationNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'MOVE_MENU',
                            defaultValue: 'forward'
                        },
                        SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.08
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 2000
                        }
                    }
                },

                // ===== 左移/右移：阻塞版 =====
                {
                    opcode: 'actionStrafeBlocking',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionStrafeBlocking',
                        default: '[DIRECTION] [DURATION] ms until finished',
                        description: 'zeroth.block.actionStrafeBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'STRAFE_MENU',
                            defaultValue: 'left'
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },
                // ===== 左移/右移：非阻塞版 =====
                {
                    opcode: 'actionStrafeNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionStrafeNoWait',
                        default: '[DIRECTION] [DURATION] ms',
                        description: 'zeroth.block.actionStrafeNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'STRAFE_MENU',
                            defaultValue: 'left'
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },

                // ===== 原地左转/右转：阻塞版 =====
                {
                    opcode: 'actionSpinBlocking',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionSpinBlocking',
                        default: '[DIRECTION] [ANGLE] degrees until finished',
                        description: 'zeroth.block.actionSpinBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'SPIN_MENU',
                            defaultValue: 'left'
                        },
                        ANGLE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 90
                        }
                    }
                },
                // ===== 原地左转/右转：非阻塞版 =====
                {
                    opcode: 'actionSpinNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionSpinNoWait',
                        default: '[DIRECTION] [ANGLE] degrees',
                        description: 'zeroth.block.actionSpinNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'SPIN_MENU',
                            defaultValue: 'left'
                        },
                        ANGLE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 90
                        }
                    }
                },

                // ===== 向前行进并左转/右转：阻塞版 =====
                {
                    opcode: 'actionTurnBlocking',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionTurnSpeedDurationBlocking',
                        default: '[DIRECTION] linear speed [LINEAR_SPEED] m/s angular speed [ANGULAR_SPEED] deg/s for [DURATION] ms until finished',
                        description: 'zeroth.block.actionTurnSpeedDurationBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'TURN_MENU',
                            defaultValue: 'left'
                        },
                        LINEAR_SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.015
                        },
                        ANGULAR_SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 8
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 2000
                        }
                    }
                },
                // ===== 向前行进并左转/右转：非阻塞版 =====
                {
                    opcode: 'actionTurnNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionTurnSpeedDurationNoWait',
                        default: '[DIRECTION] linear speed [LINEAR_SPEED] m/s angular speed [ANGULAR_SPEED] deg/s for [DURATION] ms',
                        description: 'zeroth.block.actionTurnSpeedDurationNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'TURN_MENU',
                            defaultValue: 'left'
                        },
                        LINEAR_SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.015
                        },
                        ANGULAR_SPEED: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 8
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 2000
                        }
                    }
                },

                {
                    blockType: BlockType.LABEL,
                    text: formatMessage({
                        id: 'zeroth.label.sensor',
                        default: 'Sensor',
                        description: 'zeroth.label.sensor'
                    }),
                },

                {
                    opcode: 'getJointStatus',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'zeroth.block.getJointStatus',
                        default: 'Get status of [JOINT]',
                        description: 'zeroth.block.getJointStatus'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        JOINT: {
                            type: ArgumentType.STRING,
                            menu: 'JOINT_MENU',
                            defaultValue: 'left_shoulder_pitch'
                        }
                    }
                },

                {
                    opcode: 'getJointAngle',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'zeroth.block.getJointAngle',
                        default: 'Get angle of [JOINT]',
                        description: 'zeroth.block.getJointAngle'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        JOINT: {
                            type: ArgumentType.STRING,
                            menu: 'JOINT_MENU',
                            defaultValue: 'left_shoulder_pitch'
                        }
                    }
                },
                {
                    opcode: 'getJointAnglearm',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'zeroth.block.getJointAnglearm',
                        default: 'Get all angle of Arm',
                        description: 'zeroth.block.getJointAnglearm'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        
                    },
                    disableMonitor: true
                },

                {
                    opcode: 'emojiGet',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'zeroth.block.emojiGet',
                        default: 'Get current emoji number',
                        description: 'zeroth.block.emojiGet'
                    }),
                    blockIconURI: blockico,
                    disableMonitor: true
                },

                {
                    opcode: 'audioVolumeGet',
                    blockType: BlockType.REPORTER,
                    text: formatMessage({
                        id: 'zeroth.block.audioVolumeGet',
                        default: 'Get device volume',
                        description: 'zeroth.block.audioVolumeGet'
                    }),
                    blockIconURI: blockico,
                    disableMonitor: true
                },

                {
                    opcode: 'isHeadKeyPressed',
                    blockType: BlockType.BOOLEAN,
                    blockIconURI: blockico,
                    text: formatMessage({
                        id: 'zeroth.block.isHeadKeyPressed',
                        default: 'Head button pressed?',
                        description: 'zeroth.block.isHeadKeyPressed'
                    }),
                    disableMonitor: true
                },
            ],

            menus: {
                JOINT_MENU: {
                    acceptReporters: false,
                    items: 'getJointMenu'
                },
                UPPER_BODY_JOINT_MENU: {
                    acceptReporters: false,
                    items: 'getUpperBodyJointMenu'
                },
                MOVE_MENU: {
                    acceptReporters: false,
                    items: 'getMoveMenu'
                },
                STRAFE_MENU: {
                    acceptReporters: false,
                    items: 'getStrafeMenu'
                },
                SPIN_MENU: {
                    acceptReporters: false,
                    items: 'getSpinMenu'
                },
                TURN_MENU: {
                    acceptReporters: false,
                    items: 'getTurnMenu'
                },
                CONTINUOUS_DIR_MENU: {
                    acceptReporters: false,
                    items: 'getContinuousDirMenu'
                }
            }
        };
    }

    // ==================== 积木回调（阻塞/非阻塞包装） ====================

    actionMoveBlocking(args) {
        return this.actionMove(args, true);
    }

    actionMoveNoWait(args) {
        return this.actionMove(args, false);
    }

    actionStrafeBlocking(args) {
        return this.actionStrafe(args, true);
    }

    actionStrafeNoWait(args) {
        return this.actionStrafe(args, false);
    }

    actionSpinBlocking(args) {
        return this.actionSpin(args, true);
    }

    actionSpinNoWait(args) {
        return this.actionSpin(args, false);
    }

    actionTurnBlocking(args) {
        return this.actionTurn(args, true);
    }

    actionTurnNoWait(args) {
        return this.actionTurn(args, false);
    }

    connect() {
        this.showConnectDialog();
    }
}

module.exports = Zeroth;