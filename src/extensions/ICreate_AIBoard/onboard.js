const ArgumentType = require('../../extension-support/argument-type');
const BlockType = require('../../extension-support/block-type');
const formatMessage = require('format-message');

const number = defaultValue => ({type: ArgumentType.NUMBER, defaultValue});
const string = defaultValue => ({type: ArgumentType.STRING, defaultValue});
const menu = (name, defaultValue) => ({type: ArgumentType.STRING, menu: name, defaultValue});
const label = text => ({blockType: BlockType.LABEL, text});

const blocks = [
    {
        opcode: 'isButtonPressed',
        blockType: BlockType.BOOLEAN,
        text: formatMessage({id: 'AIBoard.isButtonPressed', default: '按键 [BUTTON] 已按下？'}),
        arguments: {BUTTON: menu('button', 'A')}
    },
    {
        opcode: 'getLightLevel',
        blockType: BlockType.REPORTER,
        text: formatMessage({id: 'AIBoard.getLightLevel', default: '光敏值（0–4095）'})
    },
    {
        opcode: 'getTemperature',
        blockType: BlockType.REPORTER,
        text: formatMessage({id: 'AIBoard.getTemperature', default: '温度（°C）'})
    },
    {
        opcode: 'getHumidity',
        blockType: BlockType.REPORTER,
        text: formatMessage({id: 'AIBoard.getHumidity', default: '相对湿度（%RH）'})
    },


    {
        opcode: 'getAcceleration',
        blockType: BlockType.REPORTER,
        text: formatMessage({id: 'AIBoard.getAcceleration', default: '[AXIS] 轴加速度（g）'}),
        arguments: {AXIS: menu('axis', 'X')}
    },
    {
        // 保留旧版单轴原始值积木。固件仍以三轴元组返回数据，生成器按菜单取值。
        opcode: 'getRawAcceleration',
        blockType: BlockType.REPORTER,
        text: formatMessage({id: 'AIBoard.getRawAcceleration', default: '[AXIS] 轴加速度原始值'}),
        arguments: {AXIS: menu('axis', 'X')}
    },
    // {
    //     opcode: 'setAccelerationRange',
    //     blockType: BlockType.COMMAND,
    //     text: formatMessage({id: 'AIBoard.setAccelerationRange', default: '设置加速度量程 [RANGE]'}),
    //     arguments: {RANGE: menu('range', '2')}
    // },

  
    {
        opcode: 'setRgbColor',
        blockType: BlockType.COMMAND,
        text: '设置板载 RGB 灯 [INDEX] 红 [R] 绿 [G] 蓝 [B]',
        arguments: {INDEX: menu('rgbIndex', 'None'), R: number(255), G: number(0), B: number(0)}
    },
    {
        opcode: 'setRgbBrightness',
        blockType: BlockType.COMMAND,
        text: formatMessage({id: 'AIBoard.setRgbBrightness', default: '设置板载 RGB 灯亮度 [BRIGHTNESS]'}),
        arguments: {BRIGHTNESS: number(50)}
    },
    {opcode: 'clearRgb', blockType: BlockType.COMMAND, text: '熄灭全部板载 RGB 灯'},
   

    {opcode: 'getSoundLevel', blockType: BlockType.REPORTER, text: '麦克风声音强度（0–100）'},
    // {
    //     opcode: 'setVolume',
    //     blockType: BlockType.COMMAND,
    //     text: '设置喇叭音量 [VOL]（0–10）',
    //     arguments: {VOL: number(5)}
    // },
    // {
    //     opcode: 'playMusic',
    //     blockType: BlockType.COMMAND,
    //     text: '后台播放设备音频 [FILE]',
    //     arguments: {FILE: string('')}
    // },
    // {
    //     opcode: 'playMusicUntilDone',
    //     blockType: BlockType.COMMAND,
    //     text: '播放设备音频 [FILE] 并等待结束',
    //     arguments: {FILE: string('')}
    // },
    // {opcode: 'stopSounds', blockType: BlockType.COMMAND, text: '停止音频播放'},

    {
        opcode: 'setBacklight',
        blockType: BlockType.COMMAND,
        text: '设置屏幕背光 [VALUE]（0–100）',
        arguments: {VALUE: number(100)},
        hideFromPalette: true
    }
];

// 固定菜单以 Python 参数值保存。显示文字独立设置，避免把中文选项传给固件。
const menus = {
    button: {acceptReporters: false, items: ['A', 'B']},
    axis: {acceptReporters: false, items: ['X', 'Y', 'Z']},
    range: {
        acceptReporters: false,
        items: [2, 4, 8, 16].map(range => ({text: `±${range} g`, value: String(range)}))
    },
    rgbIndex: {
        acceptReporters: false,
        items: [{text: '全部', value: 'None'}, '0', '1', '2']
    },
    rgbEnabled: {
        acceptReporters: false,
        items: [{text: '启用', value: 'True'}, {text: '禁用', value: 'False'}]
    }
};

module.exports = {blocks, menus};
