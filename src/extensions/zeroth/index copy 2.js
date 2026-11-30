const BlockType = require('../../extension-support/block-type');
const ArgumentType = require('../../extension-support/argument-type');

const currentMode = require('../../util/mode');
const formatMessage = require('format-message');

const STORAGE_KEY = 'zeroth.websocket.config';
const DEFAULT_PORT = '12344';
const VERSION = '1.0';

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

        this.modal = null;

        this.lastStatus = null;

        this.lastAngles = null;

        this.lastEmoji = null;

        // 心跳相关
        this.heartbeatTimer = null;
        this.heartbeatMissCount = 0;

        this.config = this.loadConfig();

        this.channelMode = new BroadcastChannel('mode');

        this.channelMode.addEventListener('message', event => {
            this.mode = event.data;
            currentMode.setMode(event.data);
        });

        // 页面刷新后，尝试恢复之前的连接
        if (this.config.autoConnect && this.config.ip) {
            setTimeout(() => {
                this.connectSocket();
            }, 1000);
        }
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

        // 已经打开则不重复创建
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
                    机器人设备连接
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
                    设备 IP 地址
                </label>

                <input id="zeroth-ip"
                    placeholder="例如：192.168.20.117"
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
                    端口号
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
                    WebSocket 地址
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
                        未连接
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
                ">连接</button>

                <button id="zeroth-disconnect" style="
                    flex:1;
                    padding:12px;
                    border:0;
                    border-radius:7px;
                    background:#e74c3c;
                    color:white;
                    font-size:14px;
                    cursor:pointer;
                ">断开连接</button>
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
                this.showError('请输入设备 IP 地址');
                return;
            }

            if (!/^\d+$/.test(port) ||
                Number(port) < 1 ||
                Number(port) > 65535) {
                this.showError('请输入有效的端口号');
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

        statusText.textContent = status;

        if (status === '已连接') {
            dot.style.background = '#27ae60';
            connectButton.textContent = '已连接';
            connectButton.disabled = true;
            connectButton.style.opacity = '0.6';
            disconnectButton.disabled = false;
        } else if (status === '连接中') {
            dot.style.background = '#f39c12';
            connectButton.textContent = '连接中...';
            connectButton.disabled = true;
            disconnectButton.disabled = false;
        } else {
            dot.style.background = '#e74c3c';
            connectButton.textContent = '连接';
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

                // 启动应用层心跳
                this.startHeartbeat();

                // this.runtime.emit('PROJECT_START');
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

                // 停止心跳
                this.stopHeartbeat();

                this.rejectAllPending(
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

        // 停止心跳
        this.stopHeartbeat();

        this.rejectAllPending(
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

            // 不匹配的消息不应该结束请求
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

        // 异步事件
        if (message.type === 'actuator.joint.event') {
            console.log('关节执行事件:', message.payload);
            return;
        }

        // 机器人动作执行事件
        if (message.type === 'robot.action.event') {
            console.log('机器人动作事件:', message.payload);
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

    // ==================== 新增：心跳机制 ====================

    /**
     * 启动应用层心跳（每 15 秒发送一次 system.ping）
     * 连续 3 次未收到 pong 则认为连接不可用
     */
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

                        if (this.ws) {
                            try {
                                this.ws.close(4000, 'Heartbeat timeout');
                            } catch (e) {
                                // ignore
                            }
                        }

                        this.ws = null;

                        this.updateModalStatus();
                    }
                });
        }, 15000);
    }

    /**
     * 停止心跳
     */
    stopHeartbeat() {
        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }

        this.heartbeatMissCount = 0;
    }

    // ==================== 设备音量获取 ====================

    /**
     * 获取设备音量
     */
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
     * 执行机器人动作
     *
     * @param {string} action 动作名称
     * @param {object} parameters 动作参数
     */
    async executeRobotAction(action, parameters = {}) {
        return await this.sendRequest(
            'robot.action.execute',
            {
                action,
                parameters
            }
        );
    }

    /**
     * 站起动作
     */
    async actionStandUp() {
        try {
            const result = await this.executeRobotAction(
                'stand_up',
                {}
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向前行走
     */
    async actionGoForward(args) {
        const distance = Number(args.DISTANCE);

        if (!Number.isFinite(distance) || distance < 0.05 || distance > 0.5) {
            return '距离必须在 0.05 至 0.5 米之间';
        }

        try {
            const result = await this.executeRobotAction(
                'go-forward',
                { distance_m: distance }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向后行走
     */
    async actionGoBackward(args) {
        const distance = Number(args.DISTANCE);

        if (!Number.isFinite(distance) || distance < 0.05 || distance > 0.5) {
            return '距离必须在 0.05 至 0.5 米之间';
        }

        try {
            const result = await this.executeRobotAction(
                'go-backward',
                { distance_m: distance }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向左侧移
     */
    async actionGoLeft(args) {
        const duration = Number(args.DURATION);

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        try {
            const result = await this.executeRobotAction(
                'go-left',
                { duration_ms: duration }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向右侧移
     */
    async actionGoRight(args) {
        const duration = Number(args.DURATION);

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        try {
            const result = await this.executeRobotAction(
                'go-right',
                { duration_ms: duration }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 原地左转
     */
    async actionSpinLeft(args) {
        const angle = Number(args.ANGLE);

        if (!Number.isFinite(angle) || angle < 1 || angle > 180) {
            return '角度必须在 1 至 180 度之间';
        }

        try {
            const result = await this.executeRobotAction(
                'spin-left',
                { angle_deg: angle }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 原地右转
     */
    async actionSpinRight(args) {
        const angle = Number(args.ANGLE);

        if (!Number.isFinite(angle) || angle < 1 || angle > 180) {
            return '角度必须在 1 至 180 度之间';
        }

        try {
            const result = await this.executeRobotAction(
                'spin-right',
                { angle_deg: angle }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向前行进并左转
     */
    async actionTurnLeft(args) {
        const duration = Number(args.DURATION);

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        try {
            const result = await this.executeRobotAction(
                'turn-left',
                { duration_ms: duration }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 向前行进并右转
     */
    async actionTurnRight(args) {
        const duration = Number(args.DURATION);

        if (!Number.isFinite(duration) || duration < 100 || duration > 5000) {
            return '持续时间必须在 100 至 5000 毫秒之间';
        }

        try {
            const result = await this.executeRobotAction(
                'turn-right',
                { duration_ms: duration }
            );

            return result.accepted === true
                ? `动作已接受 (command_id: ${result.data && result.data.command_id})`
                : '设备拒绝了动作请求';
        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 获取关节状态
     */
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
     * 获取关节角度
     */
    async actuatorAngle() {
        try {
            const result = await this.sendRequest(
                'actuator.angle.get',
                {}
            );

            this.lastAngles = result.angle;

            return JSON.stringify(
                result.angle.map((value, index) => ({
                    joint: JOINTS[index],
                    angle: value
                }))
            );
        } catch (error) {
            console.error(error);
            return `错误: ${error.message}`;
        }
    }

    /**
     * 获取单个关节状态
     */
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
     * 设置全部关节角度
     *
     * args.ANGLES 必须是 JSON 数组字符串
     */
    async actuatorAngleSet(args) {
        try {
            const angles = JSON.parse(args.ANGLES);

            if (!Array.isArray(angles)) {
                throw new Error('角度必须是数组');
            }

            if (angles.length !== JOINTS.length) {
                throw new Error(
                    `需要传入 ${JOINTS.length} 个关节角度，当前为 ${angles.length} 个`
                );
            }

            if (!angles.every(value =>
                typeof value === 'number' && Number.isFinite(value)
            )) {
                throw new Error('角度数组只能包含有效数字');
            }

            const result = await this.sendRequest(
                'actuator.angle.set',
                {
                    angle: angles
                }
            );

            return result.accepted === true
                ? '指令已接受'
                : '设备拒绝了指令';

        } catch (error) {
            return `错误: ${error.message}`;
        }
    }

    /**
     * 获取当前 LCD 表情
     */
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

    /**
     * 设置 LCD 表情
     */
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

    /**
     * 关节菜单
     */
    getJointMenu() {
        return JOINTS.map(joint => ({
            text: joint,
            value: joint
        }));
    }

    /**
     * Scratch 积木定义
     */
    getInfo() {
        return {
            id: 'zeroth',

            name: formatMessage({
                id: 'zeroth.name',
                default: '乐享机器人',
                description: 'zeroth.name'
            }),

            blockIconURI,

            color1: '#9400d3',
            color2: '#8000b8',
            color3: '#7000a0',

            blocks: [
                {
                    func: 'connect',
                    blockType: BlockType.BUTTON,
                    text: '连接设备'
                },

                {
                    opcode: 'actuatorStatus',
                    blockType: BlockType.REPORTER,
                    text: '获取全部关节状态',
                    disableMonitor: true
                },

                {
                    opcode: 'actuatorAngle',
                    blockType: BlockType.REPORTER,
                    text: '获取全部关节角度',
                    disableMonitor: true
                },

                {
                    opcode: 'getJointStatus',
                    blockType: BlockType.REPORTER,
                    text: '获取 [JOINT] 的状态',
                    arguments: {
                        JOINT: {
                            type: ArgumentType.STRING,
                            menu: 'JOINT_MENU',
                            defaultValue: 'left_shoulder_pitch'
                        }
                    }
                },

                {
                    opcode: 'actuatorAngleSet',
                    blockType: BlockType.COMMAND,
                    text: '设置全部关节角度 [ANGLES]',
                    arguments: {
                        ANGLES: {
                            type: ArgumentType.STRING,
                            defaultValue: '[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]'
                        }
                    }
                },

                {
                    opcode: 'emojiGet',
                    blockType: BlockType.REPORTER,
                    text: '获取当前表情编号',
                    disableMonitor: true
                },

                {
                    opcode: 'emojiSet',
                    blockType: BlockType.COMMAND,
                    text: '设置表情编号 [INDEX]',
                    arguments: {
                        INDEX: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1
                        }
                    }
                },

                {
                    opcode: 'audioVolumeGet',
                    blockType: BlockType.REPORTER,
                    text: '获取设备音量',
                    disableMonitor: true
                },

                {
                    opcode: 'actionStandUp',
                    blockType: BlockType.COMMAND,
                    text: '站起'
                },

                {
                    opcode: 'actionGoForward',
                    blockType: BlockType.COMMAND,
                    text: '向前行走 [DISTANCE] 米',
                    arguments: {
                        DISTANCE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.3
                        }
                    }
                },

                {
                    opcode: 'actionGoBackward',
                    blockType: BlockType.COMMAND,
                    text: '向后行走 [DISTANCE] 米',
                    arguments: {
                        DISTANCE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 0.3
                        }
                    }
                },

                {
                    opcode: 'actionGoLeft',
                    blockType: BlockType.COMMAND,
                    text: '向左侧移 [DURATION] 毫秒',
                    arguments: {
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },

                {
                    opcode: 'actionGoRight',
                    blockType: BlockType.COMMAND,
                    text: '向右侧移 [DURATION] 毫秒',
                    arguments: {
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },

                {
                    opcode: 'actionSpinLeft',
                    blockType: BlockType.COMMAND,
                    text: '原地左转 [ANGLE] 度',
                    arguments: {
                        ANGLE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 90
                        }
                    }
                },

                {
                    opcode: 'actionSpinRight',
                    blockType: BlockType.COMMAND,
                    text: '原地右转 [ANGLE] 度',
                    arguments: {
                        ANGLE: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 90
                        }
                    }
                },

                {
                    opcode: 'actionTurnLeft',
                    blockType: BlockType.COMMAND,
                    text: '向前行进并左转 [DURATION] 毫秒',
                    arguments: {
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                },

                {
                    opcode: 'actionTurnRight',
                    blockType: BlockType.COMMAND,
                    text: '向前行进并右转 [DURATION] 毫秒',
                    arguments: {
                        DURATION: {
                            type: ArgumentType.NUMBER,
                            defaultValue: 1000
                        }
                    }
                }
            ],

            menus: {
                JOINT_MENU: {
                    acceptReporters: false,
                    items: 'getJointMenu'
                }
            }
        };
    }

    /**
     * 连接按钮回调
     */
    connect() {
        this.showConnectDialog();
    }
}

module.exports = Zeroth;