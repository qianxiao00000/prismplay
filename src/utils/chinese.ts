import * as OpenCC from 'opencc-js/t2cn';

let converter: ((text: string) => string) | null = null;

function getToSimplified(): (text: string) => string {
  if (!converter) {
    try {
      converter = OpenCC.Converter({ from: 't', to: 'cn' });
    } catch {
      converter = (t: string) => t;
    }
  }
  return converter;
}

/**
 * 强力归一化字符串（简体化 + 小写 + 剥离所有标点、空格及常见防和谐隔断符如 丨｜|-*#~?）
 * 专用于片名模糊匹配、跨来源去重聚合与搜索索引
 */
export function normalizeChinese(text: string): string {
  return getToSimplified()(text || '')
    .toLowerCase()
    // 清除防和谐竖线偏旁「丨」(U+4E28)、全半角竖线、连字符、波浪、星号、问号、所有中英文标点与空白
    .replace(/[\s\u00A0\u200B-\u200D\uFEFF丨｜│|/\-—–_·•・*~`@#$%^&+=\\:：;；,，.。!！?？()（）【】[\]《》〈〉「」『』'"“”‘’]+/g, '')
    .trim();
}

/**
 * 清洗资源表/网盘分享中的杂乱片名：
 * - 去除首字母索引前缀（如 "B-变丨形金丨刚"、"A 阿凡达"）
 * - 去除中文/数字之间的防和谐符号（丨｜|-_/*~ 等），但保留正常英文单词间空格和合理冒号
 * - 剥离末尾粘连的 [2024国产][悬疑 犯罪]、【2025 韩国】、(1)、多余问号 ??? 与字幕宣传后缀
 */
export function cleanDisplayTitle(raw: string): string {
  if (!raw) return '';

  let s = raw
    // 去除 Emoji 与零宽字符
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u200B-\u200D\uFEFF]/gu, '')
    // 去除解压密码片段
    .replace(/解压密码[:：]\s*[^\s】）)\]]+/g, ' ')
    // 去除开头单字母索引前缀（如 "B-变形金刚"、"A 绿皮书"、"C.星际穿越"）
    .replace(/^[A-Za-z]\s*[-._、，\s]\s*(?=[\u4e00-\u9fa50-9])/u, '')
    // 去除所有成对方括号 / 书名风格元数据块（如 [2024国产]、[悬疑 犯罪]、[彭昱畅 ...]、【2025 韩国】）
    .replace(/[【\[][^】\]]{1,80}[】\]]/g, ' ')
    // 去除末尾序号 (1) / （2） 或纯年份括号 (2024)
    .replace(/[（(]\s*(?:\d{1,2}|(?:19|20)\d{2}[^)）]{0,12})\s*[)）]/g, ' ')
    // 去除明显乱码问号（如 "暴雪 ??"、"长春花园 ????"、"Bagman?"）
    .replace(/\?{2,}/g, ' ')
    .replace(/([a-zA-Z\u4e00-\u9fa5])\?(?=\s|$)/g, '$1')
    // 去除防和谐隔断符：汉字偏旁「丨」、全半角竖线、波浪、星号
    .replace(/[丨｜│|*#~]+/g, '')
    // 去除中文/数字之间插入的连字符、下划线、斜杠、中点（如 "出-走的决-心"、"6888-女-子-营"、"打-黑"、"重--行-动"）
    .replace(/([\u4e00-\u9fa50-9])\s*[-—–_]+\s*(?=[\u4e00-\u9fa50-9])/gu, '$1')
    // 再次迭代处理连续被连字符拆开的汉字（如 "绑-架-游-戏"）
    .replace(/([\u4e00-\u9fa50-9])\s*[-—–_]+\s*(?=[\u4e00-\u9fa50-9])/gu, '$1')
    // 去除清晰度/音轨/版本修饰词
    .replace(/\b(?:4K|2160P|1080P|720P|HDR|HDR10|DV|DOVI|REMUX|BLURAY|BLU-RAY|WEBRIP|WEB-DL|HEVC|X265|X264|TC)\b/gi, ' ')
    .replace(
      /(?:完美特效字幕|特效字幕|双语特效字幕|正式版|蓝光原盘|蓝光高码|未删减版?|导演剪辑版?|国粤双轨|国英双语|国语中字|中英双字|中英字幕|高码率?)/g,
      ' '
    )
    // 去除末尾粘连的「2024国产」「2025国产喜剧 动作」「2024墨西哥」「2024台湾」等地区+年份尾巴
    .replace(
      /\s*(?:19|20)\d{2}\s*(?:国产|大陆|中国|美国|英国|韩国|日本|香港|台湾|法国|德国|意大利|印度|加拿大|西班牙|墨西哥|泰国|俄罗斯|欧美|海外)?(?:\s*(?:剧情|喜剧|动作|爱情|科幻|动画|悬疑|惊悚|恐怖|犯罪|战争|历史|奇幻|冒险|纪录片?|家庭|运动|传记|武侠|古装|灾难|音乐|歌舞|文艺|伦理))*\s*$/g,
      ''
    )
    // 去除末尾孤立的类型词（如 "夺宝寻龙：北冥鲲宫 悬疑奇幻冒险"、"保镖 动作 犯罪"）
    .replace(
      /\s+(?:(?:剧情|喜剧|动作|爱情|科幻|动画|悬疑|惊悚|恐怖|犯罪|战争|历史|奇幻|冒险|武侠|古装|家庭|传记|纪录片?)[\s/·]*){2,}$/g,
      ''
    )
    // 清理末尾残留的孤立年份和连接符号
    .replace(/\s*[-—–_+:：/\\]+\s*$/g, '')
    .replace(/^\s*[-—–_+:：/\\]+\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // 如果清洗后为空，回退去除竖线和多余空格
  if (!s) {
    s = raw.replace(/[丨｜│|]+/g, '').replace(/\s+/g, ' ').trim();
  }
  return s;
}

export function fuzzyMatchChinese(target: string, keyword: string): boolean {
  const normKey = normalizeChinese(keyword);
  if (!normKey) return true;
  return normalizeChinese(target).includes(normKey);
}
