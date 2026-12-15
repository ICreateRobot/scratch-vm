const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');

const number = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});
const string = (defaultValue = '') => ({type: ArgumentType.STRING, defaultValue});
const color = defaultValue => ({type: ArgumentType.COLOR, defaultValue});
const menu = (name, defaultValue) => ({type: ArgumentType.STRING, menu: name, defaultValue});

// 用可插入变量积木的普通输入表示 Python 对象。创建后的页面和控件可存入变量，
// 后续操作复用同一实例。父对象可留空，对应使用当前屏幕。
const parent = {PARENT: string()};
const position = (x, y) => ({X: number(x), Y: number(y)});
const size = (w, h) => ({W: number(w), H: number(h)});
const index = {INDEX: number(-1)};
const backgroundColor = {BKG_COLOR: color('#000000')};
const borderStyle = {BORDER_WIDTH: number(1), BORDER_COLOR: color('#FFFFFF')};
const fontSize = {TEXT_SIZE: menu('screenFontSize', '18')};
const onOff = (defaultValue = 'True') => menu('screenBoolean', defaultValue);
const animation = {ANIM: onOff()};

const menus = {
    screenFontSize: {acceptReporters: false, items: ['18', '14', '24']},
    screenBoolean: {
        acceptReporters: false,
        items: [
            {text: '开启', value: 'True'},
            {text: '关闭', value: 'False'}
        ]
    },
    // 固定菜单第一次创建时使用第一项。开关状态单独以关闭开头，对应构造器默认值。
    screenSwitchState: {
        acceptReporters: false,
        items: [
            {text: '关闭', value: 'False'},
            {text: '开启', value: 'True'}
        ]
    }
};

const label = text => ({blockType: BlockType.LABEL, text});
const command = (opcode, text, args = {}) => ({opcode, text, arguments: args, blockType: BlockType.COMMAND});
const reporter = (opcode, text, args = {}) => ({opcode, text, arguments: args, blockType: BlockType.REPORTER});

// 为每种控件生成同形状的创建和设置积木。界面明确标注控件名，
// 写入积木的对象插槽只传引用，不靠固定变量名查找设备上的控件。
const widget = (type, name) => {
    const object = {OBJECT: string()};
    return {
        create: (text = '', args = {}) => reporter(`screenCreate${type}`, `创建${name}${text}`, args),
        set: (property, text, args = {}) =>
            command(`screen${type}Set${property}`, `${name} [OBJECT] 设置${text}`, {...object, ...args}),
        get: (property, text, blockType = BlockType.REPORTER) => ({
            ...reporter(`screen${type}Get${property}`, `${name} [OBJECT] 的${text}`, object),
            blockType
        }),
        center: () => command(`screen${type}Center`, `${name} [OBJECT] 居中`, object)
    };
};

const positionBlocks = (control, x = 20, y = 50) => [
    control.set('Pos', '位置 x [X] y [Y]', position(x, y)),
    control.set('X', '横坐标 [X]', {X: number(x)}),
    control.set('Y', '纵坐标 [Y]', {Y: number(y)})
];

const sizeBlocks = (control, w, h) => [
    control.set('Size', '宽 [W] 高 [H]', size(w, h)),
    control.set('Width', '宽度 [W]', {W: number(w)}),
    control.set('Height', '高度 [H]', {H: number(h)})
];

const indexBlock = control => control.set('Index', '层级 [INDEX]', index);
const backgroundBlock = control => control.set('BackgroundColor', '背景色 [COLOR]', {COLOR: color('#000000')});
const borderBlocks = control => [
    control.set('BorderColor', '边框色 [COLOR]', {COLOR: color('#FFFFFF')}),
    control.set('BorderWidth', '边框宽度 [WIDTH]', {WIDTH: number(1)})
];

const textStyle = defaultText => ({
    ...backgroundColor,
    TEXT_COLOR: color('#FFFFFF'),
    TEXT: string(defaultText),
    ...fontSize
});
const textBlocks = (control, defaultText) => [
    control.set('Text', '文字 [TEXT]', {TEXT: string(defaultText)}),
    control.set('TextColor', '文字颜色 [COLOR]', {COLOR: color('#FFFFFF')}),
    control.set('TextSize', '字体大小 [TEXT_SIZE]', fontSize)
];

const background = widget('Background', '背景');
const title = widget('Title', '标题');
const textLabel = widget('Label', '文字标签');
const rectangle = widget('Rectangle', '矩形');
const circle = widget('Circle', '圆形');
const line = widget('Line', '线段');
const image = widget('Image', '图像');
const button = widget('Button', '按钮显示');
const slider = widget('Slider', '数值条');
const displaySwitch = widget('Switch', '开关显示');
const qrCode = widget('QRCode', '二维码');

const lineEnds = {X1: number(20), Y1: number(100), X2: number(120), Y2: number(100)};
const switchState = {STATE: menu('screenSwitchState', 'False')};

const blocks = [
    label('屏幕 · 页面'),
    command('screenImport', '导入屏幕库 Screen'),
    command('screenClear', '清空屏幕 父对象 [PARENT]', parent),
    reporter('screenCreateManager', '创建页面管理器'),
    reporter('screenCreatePage', '在页面管理器 [OBJECT] 中创建页面', {OBJECT: string()}),
    command('screenSwitchPage', '用页面管理器 [OBJECT] 切换到页面 [PAGE]', {OBJECT: string(), PAGE: string()}),

    label('屏幕 · 背景'),
    background.create(' 颜色 [COLOR] 父对象 [PARENT]', {COLOR: color('#000000'), ...parent}),
    background.set('Color', '颜色 [COLOR]', {COLOR: color('#000000')}),

    label('屏幕 · 标题'),
    title.create(' 层级 [INDEX] 背景 [BKG_COLOR] 字色 [TEXT_COLOR] 文字 [TEXT] 字号 [TEXT_SIZE] 父对象 [PARENT]', {
        ...index, ...textStyle('title'), ...parent
    }),
    ...textBlocks(title, 'title'),
    indexBlock(title),
    backgroundBlock(title),

    label('屏幕 · 文字标签'),
    textLabel.create(' x [X] y [Y] 宽 [W] 高 [H] 层级 [INDEX] 背景 [BKG_COLOR] 字色 [TEXT_COLOR] ' +
        '文字 [TEXT] 字号 [TEXT_SIZE] 父对象 [PARENT]', {
        ...position(20, 50), ...size(80, 40), ...index, ...textStyle('Label'), ...parent
    }),
    ...positionBlocks(textLabel),
    textLabel.set('Size', '宽 [W] 高 [H]', size(80, 40)),
    indexBlock(textLabel),
    ...textBlocks(textLabel, 'Label'),
    backgroundBlock(textLabel),

    label('屏幕 · 矩形'),
    rectangle.create(' x [X] y [Y] 宽 [W] 高 [H] 层级 [INDEX] 背景 [BKG_COLOR] 边框宽 [BORDER_WIDTH] ' +
        '边框色 [BORDER_COLOR] 父对象 [PARENT]', {
        ...position(20, 50), ...size(80, 40), ...index, ...backgroundColor, ...borderStyle, ...parent
    }),
    ...positionBlocks(rectangle),
    ...sizeBlocks(rectangle, 80, 40),
    indexBlock(rectangle),
    backgroundBlock(rectangle),
    ...borderBlocks(rectangle),

    label('屏幕 · 圆形'),
    circle.create(' x [X] y [Y] 半径 [R] 层级 [INDEX] 背景 [BKG_COLOR] 边框宽 [BORDER_WIDTH] ' +
        '边框色 [BORDER_COLOR] 父对象 [PARENT]', {
        ...position(20, 50), R: number(30), ...index, ...backgroundColor, ...borderStyle, ...parent
    }),
    ...positionBlocks(circle),
    circle.set('Radius', '半径 [R]', {R: number(30)}),
    indexBlock(circle),
    backgroundBlock(circle),
    ...borderBlocks(circle),

    label('屏幕 · 线段'),
    line.create(' 起点 x [X1] y [Y1] 终点 x [X2] y [Y2] 线宽 [WIDTH] 颜色 [COLOR] 层级 [INDEX] ' +
        '圆角 [RADIAN] 父对象 [PARENT]', {
        ...lineEnds, WIDTH: number(2), COLOR: color('#FFFFFF'), ...index, RADIAN: onOff(), ...parent
    }),
    line.set('Pos', '起点 x [X1] y [Y1] 终点 x [X2] y [Y2]', lineEnds),
    line.set('Color', '颜色 [COLOR]', {COLOR: color('#FFFFFF')}),
    line.set('Width', '线宽 [WIDTH]', {WIDTH: number(2)}),
    indexBlock(line),
    line.set('Radian', '圆角 [RADIAN]', {RADIAN: onOff()}),

    label('屏幕 · 图像'),
    image.create(' 路径 [IMG_SRC] x [X] y [Y] 层级 [INDEX] 缩放 x [SX] y [SY] 父对象 [PARENT]', {
        IMG_SRC: string(), ...position(0, 30), ...index, SX: number(1), SY: number(1), ...parent
    }),
    image.set('Scale', '缩放 x [SX] y [SY]', {SX: number(1), SY: number(1)}),
    image.set('Src', '路径 [IMG_SRC]', {IMG_SRC: string()}),
    ...positionBlocks(image, 0, 30),
    indexBlock(image),

    label('屏幕 · 按钮显示'),
    button.create(' x [X] y [Y] 宽 [W] 高 [H] 层级 [INDEX] 背景 [BKG_COLOR] 字色 [TEXT_COLOR] ' +
        '文字 [TEXT] 字号 [TEXT_SIZE] 父对象 [PARENT]', {
        ...position(50, 50), ...size(100, 50), ...index, ...textStyle('Button'), ...parent
    }),
    ...positionBlocks(button, 50, 50),
    ...sizeBlocks(button, 100, 50),
    indexBlock(button),
    backgroundBlock(button),
    ...textBlocks(button, 'Button'),

    label('屏幕 · 数值条'),
    slider.create(' x [X] y [Y] 宽 [W] 高 [H] 层级 [INDEX] 最小 [MIN_VALUE] 最大 [MAX_VALUE] 当前 [VALUE] ' +
        '背景 [BG_C] 颜色 [COLOR] 父对象 [PARENT]', {
        ...position(50, 50),
        ...size(100, 10),
        ...index,
        MIN_VALUE: number(0),
        MAX_VALUE: number(100),
        VALUE: number(50),
        BG_C: color('#2193F3'),
        COLOR: color('#2193F3'),
        ...parent
    }),
    ...positionBlocks(slider, 50, 50),
    ...sizeBlocks(slider, 100, 10),
    slider.set('Range', '最小 [MIN_VALUE] 最大 [MAX_VALUE]', {MIN_VALUE: number(0), MAX_VALUE: number(100)}),
    slider.set('Value', '数值 [VALUE] 动画 [ANIM]', {VALUE: number(50), ...animation}),
    slider.set('BgColor', '背景色 [COLOR]', {COLOR: color('#2193F3')}),
    slider.set('IndicatorColor', '数值条颜色 [COLOR]', {COLOR: color('#2193F3')}),
    indexBlock(slider),
    slider.get('Value', '当前数值'),

    label('屏幕 · 开关显示'),
    displaySwitch.create(' x [X] y [Y] 宽 [W] 高 [H] 层级 [INDEX] 背景 [BG_C] 选中背景 [BG_C_CHECKED] ' +
        '圆点 [CIRCLE_C] 状态 [STATE] 父对象 [PARENT]', {
        ...position(50, 50),
        ...size(100, 50),
        ...index,
        BG_C: color('#E7E3E7'),
        BG_C_CHECKED: color('#0288FB'),
        CIRCLE_C: color('#FFFFFF'),
        ...switchState,
        ...parent
    }),
    ...positionBlocks(displaySwitch, 50, 50),
    ...sizeBlocks(displaySwitch, 100, 50),
    indexBlock(displaySwitch),
    displaySwitch.set('BgColor', '背景色 [COLOR]', {COLOR: color('#E7E3E7')}),
    displaySwitch.set('BgColorChecked', '选中背景色 [COLOR]', {COLOR: color('#0288FB')}),
    displaySwitch.set('CircleColor', '圆点颜色 [COLOR]', {COLOR: color('#FFFFFF')}),
    displaySwitch.set('State', '状态 [STATE] 动画 [ANIM]', {...switchState, ...animation}),
    displaySwitch.get('State', '状态为开启？', BlockType.BOOLEAN),

    label('屏幕 · 二维码'),
    qrCode.create(' 内容 [DATA] x [X] y [Y] 边长 [SIZE] 父对象 [PARENT]', {
        DATA: string(), ...position(0, 0), SIZE: number(120), ...parent
    }),
    qrCode.set('Data', '内容 [DATA]', {DATA: string()}),
    ...positionBlocks(qrCode, 0, 0),
    qrCode.set('Size', '边长 [SIZE]', {SIZE: number(120)}),
    qrCode.set('DarkColor', '深色 [COLOR]', {COLOR: color('#000000')}),
    qrCode.set('LightColor', '浅色 [COLOR]', {COLOR: color('#FFFFFF')}),
    qrCode.center()
];

module.exports = {blocks, menus};
