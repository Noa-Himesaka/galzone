/**
 * VNDB 标签中文名（仅用于界面显示）
 *
 * VNDB 的标签只有英文原名，没有官方中文本地化。这里维护一份常用标签的
 * 人工译名表：命中的标签显示中文，未收录的保留 VNDB 原文 —— 即展示语言
 * 优先级「中文 > 英文」，绝不臆造不存在的译名。
 */

const TAG_ZH: Record<string, string> = {
  // 剧情结构
  'Multiple Endings': '多结局',
  'Only Good Endings': '只有好结局',
  'Only Bad Endings': '只有坏结局',
  'Linear Plot': '线性剧情',
  'Branching Plot': '分支剧情',
  'Multiple Route Mystery': '多线路悬疑',
  'Unlockable Epilogue': '可解锁后日谈',
  'Episodic Story': '章节式剧情',
  'Kinetic Novel': '无选项小说',
  'NVL': 'NVL 模式',
  'ADV': 'ADV 模式',
  'Built-in Walkthrough': '内置攻略',
  'Varying Ending Songs': '结局曲随结局变化',
  'Alternate Starting Point': '不同起点',
  'Flashback': '回忆/倒叙',
  'Time Skip': '时间跳跃',
  'Time Travel': '时间旅行',
  'Sequel': '续作',
  'Prequel': '前作',
  'Fandisc': 'Fan Disc',
  'Fan-fiction': '同人作品',
  'Parody': '恶搞/戏仿',
  'Meta-fiction': '元叙事',
  'Fourth Wall': '打破第四面墙',
  'Unreliable Narrator': '不可靠叙述者',

  // 题材与氛围
  'Romance': '恋爱',
  'Pure Love Story': '纯爱',
  'Drama': '戏剧',
  'Comedy': '喜剧',
  'Gag': '搞笑',
  'Tragedy': '悲剧',
  'Nakige': '泣系',
  'Utsuge': '郁系',
  'Mystery': '悬疑',
  'Horror': '恐怖',
  'Thriller': '惊悚',
  'Fantasy': '奇幻',
  'Science Fiction': '科幻',
  'Sci-Fi': '科幻',
  'Slice of Life': '日常',
  'School Life': '校园',
  'Historical': '历史',
  'Battle': '战斗',
  'War': '战争',
  'Superpowers': '超能力',
  'Magic': '魔法',
  'Curse': '诅咒',
  'Ghost': '幽灵',
  'Vampires': '吸血鬼',
  'Gods': '神明',
  'Demons': '魔族',
  'Robots': '机器人',
  'Androids': '人造人',
  'Artificial Intelligence': '人工智能',
  'Dystopia': '反乌托邦',
  'Post-apocalyptic': '末日之后',
  'Apocalypse': '世界末日',
  'Survival': '生存',

  // 舞台与背景
  'Modern Day Japan': '现代日本',
  'High School': '高中',
  'University': '大学',
  'Rural': '乡村',
  'Urban': '都市',
  'Seaside': '海边',
  'Shinto Shrine': '神社',
  'Snow': '雪',
  'Summer': '夏天',
  'Winter': '冬天',
  'Club Activities': '社团活动',
  'Student Club Member Heroine': '社团成员女主角',

  // 角色属性
  'Male Protagonist': '男主角',
  'Female Protagonist': '女主角视角',
  'Multiple Protagonists': '多主角',
  'Student Protagonist': '学生主角',
  'Serious Protagonist': '严肃型主角',
  'Orphan Protagonist': '孤儿主角',
  'Protagonist with Voice Acting': '主角有配音',
  'Childhood Friend Heroine': '青梅竹马女主角',
  'Tsundere Heroine': '傲娇女主角',
  'Energetic Heroine': '元气女主角',
  'Loli Heroine': '萝莉女主角',
  'Politician Heroine': '政治家女主角',
  'Older Sister Heroine': '姐姐系女主角',
  "Protagonist's Non-blood-related Sister as a Heroine": '义妹女主角',
  'Harem': '后宫',
  'Love Triangle': '三角恋',
  'Yuri': '百合',
  'BL': 'BL',
  'Otome': '乙女向',

  // 内容分级
  'Only Virgin Heroines': '全员处女',
  'Sex with Protagonist Only': '仅与主角发生关系',
  'Late Sexual Content': '后期出现性描写',
  'Sexual Content': '含性描写',
  'No Sexual Content': '无性描写',
  'Nukige': '拔作',
  'All Ages': '全年龄',

  // 表现与系统
  'Super Deformed CGs': 'Q 版 CG',
  'Unlockable Content': '可解锁内容',
  'Multiple Perspectives': '多视角',
  'Point and Click': '点击式操作',
  'Voiced Narration': '旁白配音',
  'Full Voice Acting': '全语音'
}

/** 返回标签的显示名：有中文译名用中文，否则用 VNDB 原文 */
export function tagLabel(tag: string): string {
  return TAG_ZH[tag] ?? tag
}

/** 是否收录了中文译名（用于决定是否附加 title 提示） */
export function hasTagZh(tag: string): boolean {
  return Object.prototype.hasOwnProperty.call(TAG_ZH, tag)
}
