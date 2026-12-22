const BlockType = require('../../extension-support/block-type');
const ArgumentType = require('../../extension-support/argument-type');

const currentMode = require('../../util/mode');
const formatMessage = require('format-message');

const STORAGE_KEY = 'zeroth.websocket.config';
const DEFAULT_PORT = '12344';
const VERSION = '1.0';
const blockico=require('./zerothLogo.png')

// 动作执行等待 robot.action.event 的最长等待时间（毫秒）
const ACTION_EVENT_TIMEOUT = 60000;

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

// 夹爪保留槽位索引（发送时需强制置 0）
const RESERVED_GRIPPER_INDEXES = [3, 7];

// 下半身关节单次设置允许的最大角度变化量（度）
// 关节名包含 hip / knee / ankle 视为下半身关节，可在此直接修改上限
const MAX_LOWER_BODY_DELTA = 10;

// 下半身关节关键字
const LOWER_BODY_KEYWORDS = ['hip', 'knee', 'ankle'];

const JOINT_STATUS = {
    0: '运动',
    1: '锁舵',
    2: '卸力',
    '-1': '故障'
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
     * 中止所有正在进行的阻塞操作与串行队列
     */
    abortAll() {
        console.log('收到 stopAll，正在中止所有阻塞指令');

        this._aborted = true;
        this._abortToken += 1;

        // 立即中止所有 pending 请求
        this.rejectAllPending(new Error('收到全局停止指令'));

        // 立即中止所有等待 robot.action.event 的动作
        this.rejectAllActionWaiters(new Error('收到全局停止指令'));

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
            }, 300); // 等动画结束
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
            console.error('读取配置失败:', error);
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
            console.error('保存配置失败:', error);
        }
    }

    /**
     * 获取连接状态
     */
    getConnectionStatus() {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
            return '已连接';
        }

        if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
            return '连接中';
        }

        return '未连接';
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
                    value="12344"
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
                    ws://IP:12344/ws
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

        if (status === '已连接') {
            errorText.textContent = '';
            statusId = 'zeroth.connectDialog.statusConnected';
            statusDefault = 'Connected';
        } else if (status === '连接中') {
            statusId = 'zeroth.connectDialog.statusConnecting';
            statusDefault = 'Connecting...';
        } else if (status === '连接失败') {
            statusId = 'zeroth.connectDialog.statusError';
            statusDefault = 'Connection Failed';
        }

        statusText.textContent = formatMessage({
            id: statusId,
            default: statusDefault,
            description: statusId
        });

        if (status === '已连接') {
            dot.style.background = '#27ae60';
            connectButton.textContent = formatMessage({
                id: 'zeroth.connectDialog.statusConnected',
                default: 'Connected',
                description: 'zeroth.connectDialog.statusConnected'
            });
            connectButton.disabled = true;
            connectButton.style.opacity = '0.6';
            disconnectButton.disabled = false;
        } else if (status === '连接中') {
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
            this.showError('请输入设备 IP 地址');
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

                console.log('Zeroth WebSocket 已连接:', url);

                this.updateModalStatus();

                this.startHeartbeat();

                this.fetchAndSaveAngles()
                    .then(() => console.log('初始关节角度已保存:', this.lastAngles))
                    .catch(err => console.warn('初始获取关节角度失败:', err.message));
            };

            ws.onmessage = event => {
                if (this.ws !== ws) return;

                this.handleMessage(event.data);
            };

            ws.onerror = error => {
                console.error('WebSocket 错误:', error);

                this.showError('WebSocket 连接发生错误');

                this.updateModalStatus();
            };

            ws.onclose = event => {
                if (this.ws !== ws) return;

                this.connected = false;
                this.connecting = false;
                this.ws = null;

                this.lastAngles = null;

                this.stopHeartbeat();

                this.rejectAllPending(
                    new Error('WebSocket 连接已断开')
                );

                this.rejectAllActionWaiters(
                    new Error('WebSocket 连接已断开')
                );

                console.log('WebSocket 已关闭:', event.code);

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

        this.rejectAllPending(
            new Error('用户主动断开连接')
        );

        this.rejectAllActionWaiters(
            new Error('用户主动断开连接')
        );

        this.ws = null;

        if (ws.readyState === WebSocket.OPEN ||
            ws.readyState === WebSocket.CONNECTING) {
            ws.close(1000, 'User disconnect');
        }

        this.updateModalStatus();
    }

    /**
     * 统一发送协议请求
     */
    sendRequest(type, payload = {}, timeout = 5000) {
        return new Promise((resolve, reject) => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                reject(new Error('设备尚未连接'));
                return;
            }

            const trace = this.generateUUID();

            const request = {
                version: VERSION,
                type,
                trace,
                timestamp: Date.now(),
                payload
            };

            const timer = setTimeout(() => {
                this.pendingRequests.delete(trace);
                reject(new Error(`请求超时: ${type}`));
            }, timeout);

            this.pendingRequests.set(trace, {
                resolve,
                reject,
                timer,
                expectedType: `${type}.response`
            });

            try {
                const data = JSON.stringify(request);

                if (new TextEncoder().encode(data).length > 65536) {
                    clearTimeout(timer);
                    this.pendingRequests.delete(trace);
                    reject(new Error('请求超过 64KB 限制'));
                    return;
                }

                console.log(data)
                this.ws.send(data);
            } catch (error) {
                clearTimeout(timer);
                this.pendingRequests.delete(trace);
                reject(error);
            }
        });
    }

    /**
     * 返回 trace 供 action 阻塞等待使用
     * 与 sendRequest 类似，但把 trace 暴露出去
     */
    sendActionExecuteRequest(action, parameters = {}, timeout = 5000) {
        return new Promise((resolve, reject) => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                reject(new Error('设备尚未连接'));
                return;
            }

            const trace = this.generateUUID();

            const request = {
                version: VERSION,
                type: 'robot.action.execute',
                trace,
                timestamp: Date.now(),
                payload: {
                    action,
                    parameters
                }
            };

            const timer = setTimeout(() => {
                this.pendingRequests.delete(trace);
                reject(new Error(`请求超时: robot.action.execute`));
            }, timeout);

            this.pendingRequests.set(trace, {
                resolve: payload => resolve({ trace, payload }),
                reject,
                timer,
                expectedType: 'robot.action.execute.response'
            });

            try {
                const data = JSON.stringify(request);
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
     * 等待指定 trace 的 robot.action.event
     * succeeded -> resolve(payload)；failed -> reject(Error)
     * 超时 -> reject(Error)
     */
    waitForActionEvent(trace, timeout = ACTION_EVENT_TIMEOUT) {
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                this._actionWaiters.delete(trace);
                reject(new Error(`等待动作完成超时（trace: ${trace}）`));
            }, timeout);

            this._actionWaiters.set(trace, {
                resolve,
                reject,
                timer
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
            console.error('收到无效 JSON:', rawData);
            return;
        }

        if (!message || typeof message !== 'object') return;

        console.log(message)

        // 匹配请求响应
        if (message.trace && this.pendingRequests.has(message.trace)) {
            const pending = this.pendingRequests.get(message.trace);

            if (message.type !== pending.expectedType) {
                if(message.type!="system.pong" && pending.expectedType!="system.ping.response"){
                    console.warn('响应类型不匹配:', message.type);
                    return;
                }
            }

            clearTimeout(pending.timer);
            this.pendingRequests.delete(message.trace);

            const payload = message.payload || {};

            if (payload.code === 0) {
                pending.resolve(payload);
            } else {
                pending.reject(
                    new Error(
                        `设备返回错误 ${payload.code}: ${payload.message || ''}`
                    )
                );
            }

            return;
        }

        if (message.type === 'actuator.joint.event') {
            console.log('关节执行事件:', message.payload);
            return;
        }

        if (message.type === 'robot.action.event') {
            console.log('机器人动作事件:', message.payload);

            const trace = message.trace;

            if (trace && this._actionWaiters.has(trace)) {
                const waiter = this._actionWaiters.get(trace);
                this._actionWaiters.delete(trace);
                clearTimeout(waiter.timer);

                const payload = message.payload || {};

                if (payload.status === 'succeeded') {
                    waiter.resolve(payload);
                } else {
                    waiter.reject(
                        new Error(
                            `动作执行失败（${payload.action || ''}）: ${payload.message || payload.status || 'unknown'}`
                        )
                    );
                }
            }

            return;
        }
        if (message.type === 'hardware.key.event') {
            const payload = message.payload || {};
        
            if (payload.source === 'head') {
                this.headKeyPressed = payload.pressed === true;
                console.log('头部按键状态:', this.headKeyPressed, payload);
            }
        
            return;
        }

        console.log('收到未匹配消息:', message);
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

            this.sendRequest('system.ping', {}, 10000)
                .then(() => {
                    this.heartbeatMissCount = 0;
                })
                .catch(error => {
                    this.heartbeatMissCount += 1;

                    console.warn(
                        `心跳失败 (${this.heartbeatMissCount}/3):`,
                        error.message
                    );

                    if (this.heartbeatMissCount >= 3) {
                        console.error('连续 3 次心跳失败，判定连接不可用');

                        this.stopHeartbeat();

                        this.connected = false;
                        this.connecting = false;

                        this.rejectAllPending(
                            new Error('心跳超时，连接不可用')
                        );

                        this.rejectAllActionWaiters(
                            new Error('心跳超时，连接不可用')
                        );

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
            return `错误: ${error.message}`;
        }
    }

    // ==================== 设备动作控制 ====================

    /**
     * 执行机器人动作并阻塞等待 robot.action.event
     */
    async executeRobotAction(action, parameters = {}, timeout = ACTION_EVENT_TIMEOUT) {
        const { trace, payload: responsePayload } =
            await this.sendActionExecuteRequest(action, parameters);

        if (!responsePayload || responsePayload.accepted !== true) {
            throw new Error(
                `动作未被设备接受（${action}）: ${responsePayload && responsePayload.message || 'unknown'}`
            );
        }

        const eventPayload = await this.waitForActionEvent(trace, timeout);

        return eventPayload;
    }

    /**
     * 发送机器人动作，不等待完成（非阻塞）
     * 只校验 accepted=true 即返回
     */
    async sendRobotActionNoWait(action, parameters = {}) {
        const { payload: responsePayload } =
            await this.sendActionExecuteRequest(action, parameters);

        if (!responsePayload || responsePayload.accepted !== true) {
            throw new Error(
                `动作未被设备接受（${action}）: ${responsePayload && responsePayload.message || 'unknown'}`
            );
        }

        return true;
    }

    /**
     * 站起动作
     */
    async actionStandUp() {
        try {
            await this.executeRobotAction('stand_up', {});
            return '动作已完成';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 前进/后退
     * @param {object} args
     * @param {string} args.DIRECTION forward | backward
     * @param {number} args.DISTANCE 米
     * @param {boolean} block true=阻塞到动作完成，false=发送后立即返回
     */
    async actionMove(args, block) {
        const direction = args.DIRECTION;
        const distance = Number(args.DISTANCE);

        if (direction !== 'forward' && direction !== 'backward') {
            return `错误: 未知方向 ${direction}`;
        }

        if (!Number.isFinite(distance) || distance < 0.05 || distance > 0.5) {
            return '距离必须在 0.05 至 0.5 米之间';
        }

        const action = direction === 'forward' ? 'go-forward' : 'go-backward';

        try {
            if (block) {
                await this.executeRobotAction(action, { distance_m: distance });
                return '动作已完成';
            } else {
                await this.sendRobotActionNoWait(action, { distance_m: distance });
                return '动作已发送';
            }
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 左移/右移
     */
    async actionStrafe(args, block) {
        const direction = args.DIRECTION;
        const duration = Number(args.DURATION);

        if (direction !== 'left' && direction !== 'right') {
            return `错误: 未知方向 ${direction}`;
        }

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        const action = direction === 'left' ? 'go-left' : 'go-right';

        try {
            if (block) {
                await this.executeRobotAction(action, { duration_ms: duration });
                return '动作已完成';
            } else {
                await this.sendRobotActionNoWait(action, { duration_ms: duration });
                return '动作已发送';
            }
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 原地左转/右转
     */
    async actionSpin(args, block) {
        const direction = args.DIRECTION;
        const angle = Number(args.ANGLE);

        if (direction !== 'left' && direction !== 'right') {
            return `错误: 未知方向 ${direction}`;
        }

        if (!Number.isFinite(angle) || angle < 1 || angle > 180) {
            return '角度必须在 1 至 180 度之间';
        }

        const action = direction === 'left' ? 'spin-left' : 'spin-right';

        try {
            if (block) {
                await this.executeRobotAction(action, { angle_deg: angle });
                return '动作已完成';
            } else {
                await this.sendRobotActionNoWait(action, { angle_deg: angle });
                return '动作已发送';
            }
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向前行进并左转/右转
     */
    async actionTurn(args, block) {
        const direction = args.DIRECTION;
        const duration = Number(args.DURATION);

        if (direction !== 'left' && direction !== 'right') {
            return `错误: 未知方向 ${direction}`;
        }

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        const action = direction === 'left' ? 'turn-left' : 'turn-right';

        try {
            if (block) {
                await this.executeRobotAction(action, { duration_ms: duration });
                return '动作已完成';
            } else {
                await this.sendRobotActionNoWait(action, { duration_ms: duration });
                return '动作已发送';
            }
        } catch (error) {
            return `错误: ${error.message}`;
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
                    status: JOINT_STATUS[value] || '未知状态'
                }))
            );
        } catch (error) {
            console.error(error);
            return `错误: ${error.message}`;
        }
    }

    /**
     * 获取全部关节角度并保存到 this.lastAngles
     */
    async fetchAndSaveAngles() {
        const result = await this.sendRequest(
            'actuator.angle.get',
            {}
        );

        if (!Array.isArray(result.angle) ||
            result.angle.length !== JOINTS.length) {
            throw new Error('设备返回的角度数据格式不正确');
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
            return `错误: ${error.message}`;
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
                return '未知关节';
            }

            const value = result.status[index];

            return JOINT_STATUS[value] || '未知状态';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 获取单个关节角度
     */
    async getJointAngle(args) {
        const joint = args.JOINT;
        const index = JOINTS.indexOf(joint);

        if (index < 0) {
            return '未知关节';
        }

        try {
            const angles = await this.fetchAndSaveAngles();

            return angles[index];
            // return angles
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    isHeadKeyPressed() {
        return this.headKeyPressed;
    }

    /**
     * 设置单个关节角度
     */
    setJointAngle(args) {
        const token = this._abortToken;

        const run = async () => {
            if (this.isAborted(token)) {
                return '已停止';
            }

            const joint = args.JOINT;
            const angle = Number(args.ANGLE);

            if (!Number.isFinite(angle)) {
                return '错误: 角度必须是有效数字';
            }

            const index = JOINTS.indexOf(joint);

            if (index < 0) {
                return `错误: 未知关节 ${joint}`;
            }

            try {
                const currentAngles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return '已停止';
                }

                if (this.isLowerBodyJoint(joint)) {
                    const current = currentAngles[index];

                    if (!Number.isFinite(current)) {
                        return `错误: 无法读取关节 ${joint} 的当前角度`;
                    }

                    if (Math.abs(angle - current) > MAX_LOWER_BODY_DELTA) {
                        const message =
                            `设置的角度与当前角度不能超过${MAX_LOWER_BODY_DELTA}度` +
                            `（${joint} 当前 ${current}°，目标 ${angle}°）`;

                        this.showToast(message);

                        try {
                            this.runtime.stopAll();
                        } catch (e) {
                            console.warn('runtime.stopAll 调用失败:', e);
                        }

                        return '已停止';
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
                    return '已停止';
                }

                if (result.accepted !== true) {
                    return '设备拒绝了指令';
                }

                await this.waitUntilJointReached(index, angle, 100, 200, 30000, token);

                return '指令已接受';
            } catch (error) {
                if (this.isAborted(token)) {
                    return '已停止';
                }
                return `错误: ${error.message}`;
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
                throw new Error(
                    `等待关节到达目标角度超时（目标 ${targetAngle}°，容差 ±${tolerance}°）`
                );
            }

            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
                throw new Error('设备连接已断开');
            }

            try {
                const angles = await this.fetchAndSaveAngles();

                if (this.isAborted(token)) {
                    return;
                }

                const current = angles[jointIndex];

                // console.log(`（目标 ${targetAngle}°，当前${current}°）`)
                if (Number.isFinite(current) &&
                    Math.abs(current - targetAngle) <= tolerance) {
                    return;
                }
            } catch (error) {
                if (this.isAborted(token)) {
                    return;
                }
                console.warn('轮询关节角度失败，将重试:', error.message);
            }

            await new Promise(resolve => setTimeout(resolve, pollInterval));
        }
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
            return '表情编号必须在 0-71 之间';
        }

        try {
            const result = await this.sendRequest(
                'lcd.emoji.set',
                {
                    index
                }
            );

            return result.accepted === true
                ? '表情设置指令已接受'
                : '设备拒绝了表情设置';
        } catch (error) {
            return `错误: ${error.message}`;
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

                // ===== 前进/后退：阻塞版 =====
                {
                    opcode: 'actionMoveBlocking',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionMoveBlocking',
                        default: '[DIRECTION] [DISTANCE] meters until finished',
                        description: 'zeroth.block.actionMoveBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'MOVE_MENU',
                            defaultValue: 'forward'
                        },
                        DISTANCE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.3
                        }
                    }
                },
                // ===== 前进/后退：非阻塞版 =====
                {
                    opcode: 'actionMoveNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionMoveNoWait',
                        default: '[DIRECTION] [DISTANCE] meters',
                        description: 'zeroth.block.actionMoveNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'MOVE_MENU',
                            defaultValue: 'forward'
                        },
                        DISTANCE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.3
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
                        id: 'zeroth.block.actionTurnBlocking',
                        default: '[DIRECTION] [DURATION] ms until finished',
                        description: 'zeroth.block.actionTurnBlocking'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'TURN_MENU',
                            defaultValue: 'left'
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },
                // ===== 向前行进并左转/右转：非阻塞版 =====
                {
                    opcode: 'actionTurnNoWait',
                    blockType: BlockType.COMMAND,
                    text: formatMessage({
                        id: 'zeroth.block.actionTurnNoWait',
                        default: '[DIRECTION] [DURATION] ms',
                        description: 'zeroth.block.actionTurnNoWait'
                    }),
                    blockIconURI: blockico,
                    arguments: {
                        DIRECTION: {
                            type: ArgumentType.STRING,
                            menu: 'TURN_MENU',
                            defaultValue: 'left'
                        },
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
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