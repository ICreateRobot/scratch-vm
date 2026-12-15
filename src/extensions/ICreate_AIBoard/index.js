const BlockType = require('../../extension-support/block-type');
const onboard = require('./onboard');
const screen = require('./screen');
const expansion = require('./expansion');

class AIBoard {
    getInfo () {
        return {
            id: 'AIBoard',
            name: 'AI Board',
            color1: '#3F51B5',
            color2: '#36469C',
            color3: '#2D3A82',
            blocks: [
                ...onboard.blocks,
                // 屏幕积木退出板载工具箱。保留 opcode 和菜单，让已使用这些积木的项目仍可打开并生成代码。
                ...screen.blocks.filter(block => block.opcode).map(block => ({...block, hideFromPalette: true})),
                // GUI 用这个标记将同一扩展拆成两个可点击的积木分类。
                // 扩展 ID 仍是 AIBoard，旧项目可按原 opcode 加载相同的积木。
                {blockType: BlockType.XML, xml: '<sep data-aiboard-expansion="true"/>'},
                ...expansion.blocks
            ].map(block => {
                if (block.blockType === BlockType.LABEL || block.blockType === BlockType.XML) return block;
                // 下载模式只在生成的 Python 中访问硬件。关闭数值监视器，避免 VM 尝试读取硬件。
                return {func: 'noop', disableMonitor: true, ...block};
            }),
            menus: {...onboard.menus, ...screen.menus, ...expansion.menus}
        };
    }

    noop () {}
}

module.exports = AIBoard;
