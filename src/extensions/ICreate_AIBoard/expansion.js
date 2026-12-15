const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');

const number = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});
const menu = (name, defaultValue) => ({type: ArgumentType.STRING, menu: name, defaultValue});
// 对象入口允许插入变量或构造积木。空文本表示尚未连接对象，留给生成器处理。
const object = () => ({type: ArgumentType.STRING, defaultValue: ''});
const label = text => ({blockType: BlockType.LABEL, text});
const command = (opcode, text, args) => ({opcode, blockType: BlockType.COMMAND, text, arguments: args});
const reporter = (opcode, text, args) => ({opcode, blockType: BlockType.REPORTER, text, arguments: args});
const dropdown = items => ({acceptReporters: false, items});

const analogPins = ['P0', 'P1', 'P2'];
const expansionPins = [...analogPins, 'P3', 'P4', 'P6', 'P7', 'P8', 'P9', 'P10', 'P12', 'P13', 'P14', 'P15', 'P16'];
const edgeServoPins = ['P3', 'P4', 'P12', 'P9', ...analogPins, 'P7'];
const analogSensors = [
    ['SmokeSensor', '烟雾传感器'],
    ['FlameSensor', '火焰传感器'],
    ['GrayscaleSensor', '灰度传感器'],
    ['Potentiometer', '电位器']
];

const legacyAnalogSensor = (id, name) => [
    reporter(`create${id}`, `创建 ${name} 引脚 [PIN]`, {PIN: menu('expansionAnalogPin', 'P0')}),
    reporter(`read${id}`, `[SENSOR] 的${name}读数`, {SENSOR: object()}),
    reporter(`read${id}Raw`, `[SENSOR] 的${name}原始 ADC（0–1023）`, {SENSOR: object()}),
    command(`release${id}`, `释放${name} [SENSOR] 的引脚`, {SENSOR: object()})
];

// 旧项目里保存了原操作码和对象插槽。保留原定义供项目加载和生成 Python，
// 同一操作的端口式积木使用独立操作码，避免旧项目里的变量输入被改成下拉菜单。
const legacyBlocks = [
    ...analogSensors.flatMap(([id, name]) => legacyAnalogSensor(id, name)),

    // 超声波默认自动配对 P0/P1/P2 与 P13/P14/P15。使用其他 Trig 引脚时需要选择 Echo。
    reporter('createUltrasonic', '创建超声波　Trig [PIN]　Echo [ECHO]', {
        PIN: menu('expansionPin', 'P0'), ECHO: menu('expansionEchoPin', '')
    }),
    reporter('readUltrasonicDistance', '[SENSOR] 的距离（cm）', {SENSOR: object()}),
    reporter('readUltrasonicEcho', '[SENSOR] 的回波宽度（µs）　超时 [TIMEOUT] µs', {
        SENSOR: object(), TIMEOUT: number(30000)
    }),
    command('releaseUltrasonic', '释放超声波 [SENSOR] 的 Trig 和 Echo', {SENSOR: object()}),

    reporter('createJoystick', '创建 I²C 摇杆（P20/P19）'),
    reporter('readJoystick', '[STICK] 的摇杆坐标（X, Y）', {STICK: object()}),
    reporter('readJoystickDirection', '[STICK] 的摇杆方向　阈值 [THRESHOLD]', {
        STICK: object(), THRESHOLD: number(50)
    }),

    // P7 由板载 RGB 共享。若为外设选用 P7，程序需先禁用 RGB 来释放引脚。
    reporter('createLed', '创建 LED　引脚 [PIN]', {PIN: menu('expansionPin', 'P0')}),
    command('turnLedOn', '点亮 LED [LED]', {LED: object()}),
    command('turnLedOff', '熄灭 LED [LED]', {LED: object()}),
    command('setLedBrightness', '设置 LED [LED] 的亮度 [VALUE]（0–1023）', {
        LED: object(), VALUE: number(512)
    }),
    command('releaseLed', '释放 LED [LED] 的引脚（先熄灭）', {LED: object()}),

    reporter('createFan', '创建风扇　引脚 [PIN]', {PIN: menu('expansionPin', 'P0')}),
    command('setFanSpeed', '设置风扇 [FAN] 的 PWM 值 [VALUE]（0–1023）', {
        FAN: object(), VALUE: number(512)
    }),
    command('stopFan', '停止风扇 [FAN]', {FAN: object()}),
    command('releaseFan', '释放风扇 [FAN] 的引脚（先停止）', {FAN: object()}),

    // 普通舵机使用扩展板 S 端口，脉宽和最大角度由构造参数决定。
    reporter('createServo', '创建舵机　端口 [PORT]　脉宽 [MIN] 到 [MAX] µs　最大角度 [ANGLE]°', {
        PORT: menu('expansionServoPort', 's1'), MIN: number(600), MAX: number(2400), ANGLE: number(300)
    }),
    command('writeServoAngle', '设置舵机 [SERVO] 的角度 [ANGLE]°', {SERVO: object(), ANGLE: number(90)}),
    command('detachServo', '关闭舵机 [SERVO] 的输出并释放端口', {SERVO: object()}),

    // 有限时长的 run_for() 用空白超时参数表示由固件按运行时长计算。
    reporter('createServoMotor', '创建 I²C 伺服电机　灯颜色 [COLOR]', {COLOR: menu('expansionMotorColor', 'red')}),
    command('runServoMotor', '让伺服电机 [MOTOR] 连续转动　速度 [SPEED]（−100 到 100）', {
        MOTOR: object(), SPEED: number(50)
    }),
    command('runServoMotorTo', '让伺服电机 [MOTOR] 转到绝对角度 [ANGLE]°　速度 [SPEED]　[WAIT]　超时 [TIMEOUT] ms', {
        MOTOR: object(),
        ANGLE: number(90),
        SPEED: number(50),
        WAIT: menu('expansionMotorWait', 'False'),
        TIMEOUT: number(10000)
    }),
    command('rotateServoMotor', '让伺服电机 [MOTOR] 相对转动 [ANGLE]°　速度 [SPEED]　[WAIT]　超时 [TIMEOUT] ms', {
        MOTOR: object(),
        ANGLE: number(90),
        SPEED: number(50),
        WAIT: menu('expansionMotorWait', 'False'),
        TIMEOUT: number(10000)
    }),
    command('runServoMotorFor', [
        '让伺服电机 [MOTOR] 以速度 [SPEED] 转动 [SECONDS] 秒',
        '[WAIT]　超时 [TIMEOUT] ms（留空自动）'
    ], {
        MOTOR: object(),
        SPEED: number(50),
        SECONDS: number(1),
        WAIT: menu('expansionMotorWait', 'False'),
        TIMEOUT: {type: ArgumentType.STRING, defaultValue: ''}
    }),
    command('waitForServoMotor', '等待伺服电机 [MOTOR] 完成　超时 [TIMEOUT] ms', {
        MOTOR: object(), TIMEOUT: number(10000)
    }),
    reporter('readServoMotor', '[MOTOR] 的伺服电机反馈（速度、角度、状态）', {MOTOR: object()}),
    command('stopServoMotor', '停止伺服电机 [MOTOR]', {MOTOR: object()}),

    reporter('createGpio', '创建通用引脚 [PIN]', {PIN: menu('expansionPin', 'P0')}),
    reporter('readGpioDigital', '读取引脚 [GPIO] 的数字电平　[PULL]', {
        GPIO: object(), PULL: menu('expansionGpioPull', '')
    }),
    command('writeGpioDigital', '让引脚 [GPIO] 输出数字电平 [VALUE]', {
        GPIO: object(), VALUE: menu('expansionGpioLevel', '1')
    }),
    reporter('readGpioAnalog', '读取引脚 [GPIO] 的 10 位模拟值', {GPIO: object()}),
    reporter('readGpioRawAnalog', '读取引脚 [GPIO] 的 12 位原始模拟值', {GPIO: object()}),
    command('writeGpioPwm', '让引脚 [GPIO] 输出 PWM 值 [VALUE]（0–1023）', {
        GPIO: object(), VALUE: number(512)
    }),
    command('releaseGpio', '释放通用引脚 [GPIO] 为浮空输入', {GPIO: object()}),

    // 构造直连舵机会立即输出 90°，端口列表采用固件允许的金手指引脚。
    reporter('createEdgeServo', '创建直连舵机　引脚 [PIN]　脉宽 [MIN] 到 [MAX] µs', {
        PIN: menu('expansionEdgeServoPin', 'P3'), MIN: number(500), MAX: number(2500)
    }),
    command('writeEdgeServoAngle', '设置直连舵机 [SERVO] 的角度 [ANGLE]°', {
        SERVO: object(), ANGLE: number(90)
    }),
    command('detachEdgeServo', '关闭直连舵机 [SERVO] 的输出并释放引脚', {SERVO: object()})
];

const analogPort = {PIN: menu('expansionAnalogPin', 'P0')};
const digitalPort = {PIN: menu('expansionPin', 'P0')};
const legacyUltrasonicPorts = {...digitalPort, ECHO: menu('expansionEchoPin', '')};
const servoPort = {PORT: menu('expansionServoPort', 's1')};
const motorColor = {COLOR: menu('expansionMotorColor', 'red')};
const edgeServoPort = {PIN: menu('expansionEdgeServoPin', 'P3')};

// 旧项目保留原来的传感器操作码和参数。手动 Echo 接线和摇杆双轴读数仍能加载和生成代码，
// 新项目的工具箱只提供自动配对的超声波和单轴摇杆读值积木。
const legacyPortSensorBlocks = [
    ...analogSensors.map(([id, name]) =>
        reporter(`read${id}RawAtPort`, `${name} [PIN] 的原始值（0–1023）`, analogPort)),
    reporter('readUltrasonicDistanceAtPort', '超声波 Trig [PIN] Echo [ECHO] 的距离（cm）', legacyUltrasonicPorts),
    reporter('readUltrasonicEchoAtPort', '超声波 Trig [PIN] Echo [ECHO] 的回波（µs） 超时 [TIMEOUT] µs', {
        ...legacyUltrasonicPorts, TIMEOUT: number(30000)
    }),
    reporter('readJoystickAtPort', '摇杆的坐标（X、Y）'),
    // reporter('readJoystickDirectionAtPort', 'I²C 摇杆的方向 阈值 [THRESHOLD]', {THRESHOLD: number(50)})
];

// 旧项目分别保存点亮和熄灭的操作码，新工具箱把两种动作合并为一个下拉菜单。
const legacyPortLedBlocks = [
    command('turnLedOnAtPort', '点亮 LED [PIN]', digitalPort),
    command('turnLedOffAtPort', '熄灭 LED [PIN]', digitalPort)
];

const motorMoveOptions = {
    SPEED: number(50),
    WAIT: menu('expansionMotorWait', 'False'),
    TIMEOUT: number(10000)
};

const portBlocks = [
    label('传感器'),
    ...analogSensors.map(([id, name]) => reporter(`read${id}AtPort`, `${name} [PIN] 的值`, analogPort)),

    // 只有 P0、P1、P2 支持固件自动配对 Echo，分别对应 P13、P14、P15，因此只提供 Trig 下拉菜单。
    reporter('readUltrasonicDistanceAutoAtPort', '超声波 [PIN] 的距离（cm）', analogPort),

    // I²C 摇杆使用固定总线及地址。用户选择 X 或 Y，由 Python 生成器从固件读数中取一个数值。
    reporter('readJoystickAxis', '摇杆 [AXIS] 轴的值', {AXIS: menu('expansionJoystickAxis', 'X')}),

    // P7 由板载 RGB 共享。接线到 P7 时，程序需先调用 bot.rgb.enable(enabled=False) 释放引脚。
    // label('LED'),
    // command('setLedStateAtPort', '将 LED [PIN] [STATE]', {
    //     ...digitalPort, STATE: menu('expansionLedState', 'True')
    // }),
    // command('setLedBrightnessAtPort', '设置 LED [PIN] 的亮度 [VALUE]（0–1023）', {
    //     ...digitalPort, VALUE: number(512)
    // }),

    label('风扇'),
    command('setFanSpeedAtPort', '设置风扇 [PIN] 的 PWM 值 [VALUE]（0–1023）', {
        ...digitalPort, VALUE: number(512)
    }),
    command('stopFanAtPort', '停止风扇 [PIN]', digitalPort),

    // 常用角度积木默认采用固件参数，配置积木允许按端口指定不同规格的舵机。
    label('舵机'),
    command('writeServoAngleAtPort', '设置舵机 [PORT] 的角度 [ANGLE]°', {...servoPort, ANGLE: number(90)}),
    // command('detachServoAtPort', '关闭舵机 [PORT] 的输出', servoPort),
    // command('configureServoAtPort', '配置舵机 [PORT] 的脉宽 [MIN] 到 [MAX] µs 最大角度 [ANGLE]°', {
    //     ...servoPort, MIN: number(600), MAX: number(2400), ANGLE: number(300)
    // }),

    // 伺服电机通过外壳灯颜色选择 I²C 地址。定时运行的超时留空时由固件计算。
    // label('I²C 伺服电机'),
    // command('runServoMotorAtPort', '让伺服电机 [COLOR] 连续转动 速度 [SPEED]（−100 到 100）', {
    //     ...motorColor, SPEED: number(50)
    // }),
    // command('runServoMotorToAtPort', [
    //     '让伺服电机 [COLOR] 转到绝对角度 [ANGLE]° 速度 [SPEED]',
    //     '[WAIT] 超时 [TIMEOUT] ms'
    // ], {...motorColor, ANGLE: number(90), ...motorMoveOptions}),
    // command('rotateServoMotorAtPort', [
    //     '让伺服电机 [COLOR] 相对转动 [ANGLE]° 速度 [SPEED]',
    //     '[WAIT] 超时 [TIMEOUT] ms'
    // ], {...motorColor, ANGLE: number(90), ...motorMoveOptions}),
    // command('runServoMotorForAtPort', [
    //     '让伺服电机 [COLOR] 以速度 [SPEED] 转动 [SECONDS] 秒',
    //     '[WAIT] 超时 [TIMEOUT] ms（留空自动）'
    // ], {
    //     ...motorColor,
    //     SPEED: number(50),
    //     SECONDS: number(1),
    //     WAIT: menu('expansionMotorWait', 'False'),
    //     TIMEOUT: {type: ArgumentType.STRING, defaultValue: ''}
    // }),
    // command('waitForServoMotorAtPort', '等待伺服电机 [COLOR] 完成 超时 [TIMEOUT] ms', {
    //     ...motorColor, TIMEOUT: number(10000)
    // }),
    // reporter('readServoMotorAtPort', '伺服电机 [COLOR] 的反馈（速度、角度、状态）', motorColor),
    // command('stopServoMotorAtPort', '停止伺服电机 [COLOR]', motorColor),

    // label('通用引脚'),
    // reporter('readGpioDigitalAtPort', '读取引脚 [PIN] 的数字电平 [PULL]', {
    //     ...digitalPort, PULL: menu('expansionGpioPull', '')
    // }),
    // command('writeGpioDigitalAtPort', '让引脚 [PIN] 输出数字电平 [VALUE]', {
    //     ...digitalPort, VALUE: menu('expansionGpioLevel', '1')
    // }),
    // reporter('readGpioAnalogAtPort', '读取引脚 [PIN] 的 10 位模拟值', analogPort),
    // reporter('readGpioRawAnalogAtPort', '读取引脚 [PIN] 的 12 位原始模拟值', analogPort),
    // command('writeGpioPwmAtPort', '让引脚 [PIN] 输出 PWM 值 [VALUE]（0–1023）', {
    //     ...digitalPort, VALUE: number(512)
    // }),

    // label('直连舵机'),
    // command('writeEdgeServoAngleAtPort', '设置直连舵机 [PIN] 的角度 [ANGLE]°', {
    //     ...edgeServoPort, ANGLE: number(90)
    // }),
    // command('detachEdgeServoAtPort', '关闭直连舵机 [PIN] 的输出', edgeServoPort),
    // command('configureEdgeServoAtPort', '配置直连舵机 [PIN] 的脉宽 [MIN] 到 [MAX] µs', {
    //     ...edgeServoPort, MIN: number(500), MAX: number(2500)
    // })
];

const hiddenBlocks = [...legacyBlocks, ...legacyPortSensorBlocks, ...legacyPortLedBlocks]
    .map(block => ({...block, hideFromPalette: true}));

module.exports = {
    blocks: [...hiddenBlocks, ...portBlocks],
    menus: {
        expansionAnalogPin: dropdown(analogPins),
        expansionPin: dropdown(expansionPins),
        expansionEchoPin: dropdown([{text: '自动配对', value: ''}, ...expansionPins]),
        expansionJoystickAxis: dropdown(['X', 'Y']),
        expansionLedState: dropdown([{text: '点亮', value: 'True'}, {text: '熄灭', value: 'False'}]),
        expansionServoPort: dropdown(['s1', 's2', 's3', 's4']),
        expansionMotorColor: dropdown([
            {text: '红（0x51）', value: 'red'},
            {text: '绿（0x52）', value: 'green'},
            {text: '蓝（0x53）', value: 'blue'},
            {text: '黄（0x54）', value: 'yellow'}
        ]),
        expansionMotorWait: dropdown([{text: '不等待', value: 'False'}, {text: '等待完成', value: 'True'}]),
        expansionGpioPull: dropdown([
            {text: '无上下拉', value: ''}, {text: '上拉', value: 'up'}, {text: '下拉', value: 'down'}
        ]),
        expansionGpioLevel: dropdown([{text: '高（1）', value: '1'}, {text: '低（0）', value: '0'}]),
        expansionEdgeServoPin: dropdown(edgeServoPins)
    }
};
