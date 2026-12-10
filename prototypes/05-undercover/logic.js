/* 05-undercover「圆桌卧底」—— 纯逻辑 + 本地 AI + 云端 prompt 构造/解析。无 DOM。
 * 5 人局：你 + 4 个 AI。平民拿词 A，卧底拿近义词 B。每轮：描述 → 讨论（AI 说怀疑谁）→ 投票。
 * 卧底出局后可猜平民词翻盘；剩 3 人卧底仍在 → 卧底胜。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../_shared/rng.js'));
  else root.GameLogic = factory(root.RNG);
})(typeof self !== 'undefined' ? self : this, function (RNG) {
  'use strict';

  // ───────────────────────── 词库 ─────────────────────────
  // s: 两个词共享的属性；A: 只属于 a；B: 只属于 b。"文本:清晰度(1-3)"，清晰度越高越直指该词（也越容易让卧底猜到）。
  var PAIRS = [
    { c: '食物', a: '饺子', b: '包子', s: ['面皮包着馅', '有肉馅也有素馅', '中国传统面食', '北方人常吃', '可以冷冻保存', '热乎的最好吃'], A: ['过年守岁要吃:3', '下锅煮着吃:2', '蘸醋最香:2', '捏出一圈花边:1', '长得像元宝:3'], B: ['发面皮很松软:2', '早餐铺天天卖:1', '拳头那么大:1', '天津狗不理有名:3', '一口咬不完:1'] },
    { c: '动物', a: '猫', b: '狗', s: ['常见的宠物', '毛茸茸的', '四条腿', '有尾巴', '鼻子很灵', '会掉毛'], A: ['会喵喵叫:3', '喜欢抓老鼠:3', '晚上眼睛发光:2', '爱舔毛洗脸:2', '高冷不爱理人:1'], B: ['每天要出门遛:2', '会看家护院:2', '会汪汪叫:3', '见人摇尾巴:2', '最忠诚的朋友:1'] },
    { c: '饮品', a: '咖啡', b: '奶茶', s: ['一杯能喝很久', '可以加冰', '年轻人爱喝', '能提神', '可以加奶', '街上门店很多'], A: ['苦得醒脑:2', '拉花很好看:2', '美式拿铁都是:3', '打工人续命:1', '豆子要烘焙:3'], B: ['里面有珍珠:3', '甜到齁:1', '用茶底做的:2', '能加芋泥布丁:2', '喝多了长胖:1'] },
    { c: '饮品', a: '牛奶', b: '豆浆', s: ['白色的饮品', '早餐常喝', '可以热着喝', '富含蛋白质', '装在杯子或盒里'], A: ['奶牛产的:3', '乳糖不耐受怕它:2', '可以做成酸奶:2', '冲麦片常用:1', '有全脂脱脂:2'], B: ['黄豆磨出来的:3', '配油条绝了:2', '有甜的有咸的:1', '在家能用机器打:1', '有股豆腥味:2'] },
    { c: '食物', a: '火锅', b: '麻辣烫', s: ['食材可以自己挑', '汤底热乎乎', '可以很辣', '毛肚丸子常见', '冬天特别想吃', '吃完一身味'], A: ['围着一口锅涮:2', '一大群人聚餐:1', '自己下锅自己捞:2', '重庆老北京都有:2', '鸳鸯锅分两半:3'], B: ['选好菜按斤称:3', '一个人也能吃:1', '店里煮好端上来:2', '用一个大碗装:2', '街边小店很多:1'] },
    { c: '水果', a: '苹果', b: '梨', s: ['一种水果', '长在树上', '口感脆脆的', '可以削皮吃', '秋天成熟', '品种很多'], A: ['红彤彤的:2', '手机品牌同名:3', '一天一个医生远离:3', '砸了牛顿的头:3', '富士很出名:2'], B: ['不能分着吃:3', '冰糖炖了润肺:3', '果肉有点沙:2', '形状上小下大:2', '黄皮的居多:1'] },
    { c: '水果', a: '西瓜', b: '哈密瓜', s: ['夏天常吃', '汁水很多', '很甜', '个头挺大', '切开分着吃', '冰镇更好吃'], A: ['红瓤黑籽:3', '拍一拍听声音:2', '皮是绿条纹的:2', '拿勺挖半个吃:1', '吃完一肚子水:1'], B: ['新疆特产:2', '果肉是橙黄色:2', '皮上有网纹:3', '籽集中在中间:1', '有股浓郁香味:1'] },
    { c: '日用', a: '筷子', b: '勺子', s: ['吃饭的餐具', '有不锈钢的', '有木头做的', '每家都有好几把', '用完要洗'], A: ['一次用一双:3', '夹菜用的:2', '外国人学不会:2', '长长细细的:2', '不能插在饭上:2'], B: ['喝汤要用它:2', '有个凹下去的头:3', '小孩先学会它:1', '挖西瓜也能用:1', '可以舀东西:2'] },
    { c: '日用', a: '雨伞', b: '雨衣', s: ['下雨天用的', '防水的', '有各种颜色', '出门记得带', '有一次性的'], A: ['用手撑着:2', '晴天也能遮阳:2', '有折叠款:2', '一按就弹开:2', '骨架是金属的:1'], B: ['穿在身上:3', '骑电动车常用:2', '连着帽子:2', '能腾出两只手:1', '像斗篷一样:2'] },
    { c: '日用', a: '枕头', b: '被子', s: ['床上用品', '软软的', '睡觉离不开', '要经常晒晒', '里面有填充物', '有各种花色'], A: ['垫在头下面:3', '高度很讲究:2', '乳胶荞麦都有:2', '可以抱着睡:1', '打闹时能扔:1'], B: ['盖在身上:3', '冬天要厚的:2', '每天要叠好:2', '蚕丝羽绒都有:2', '早上起不来怪它:1'] },
    { c: '日用', a: '牙刷', b: '牙膏', s: ['每天早晚都用', '放在洗手台上', '保护牙齿', '要定期换新', '超市日用区有'], A: ['有电动的:2', '头上一撮毛:2', '手柄长长的:1', '三个月换一次:2', '分软毛硬毛:2'], B: ['要挤着用:2', '有薄荷味:2', '装在软管里:2', '白色膏状:2', '含氟防蛀:3'] },
    { c: '科技', a: '手机', b: '平板', s: ['电子产品', '有触摸屏', '能刷视频', '要经常充电', '能装App', '苹果也做'], A: ['随身揣口袋:2', '主要用来打电话:3', '一天看几百次:1', '摔了屏幕就碎:1', '能发短信:2'], B: ['屏幕比较大:2', '小孩上网课用:2', '一般放在家里:1', '能配手写笔:2', '躺着追剧刚好:1'] },
    { c: '地点', a: '电影院', b: '剧院', s: ['要买票进场', '座位一排排', '灯一关就安静', '前面有大舞台或屏', '约会好去处', '不能大声喧哗'], A: ['捧着爆米花:3', '戴3D眼镜:3', '看大银幕:2', '新片首映:2', '一天放好多场:1'], B: ['真人在台上演:3', '演完鞠躬谢幕:2', '话剧歌剧都有:3', '票价往往更贵:1', '有中场休息:2'] },
    { c: '地点', a: '图书馆', b: '书店', s: ['有很多书', '书架一排排', '很安静', '能看到新书', '学生常去', '按类别摆放'], A: ['要办借阅证:3', '可以免费借:2', '考研党占座:2', '书要按时还:2', '有自习室:1'], B: ['书能买回家:3', '门口有收银台:2', '有时还卖咖啡:1', '新书打折促销:2', '有文创周边:1'] },
    { c: '职业', a: '医生', b: '护士', s: ['在医院工作', '穿白色工作服', '要轮夜班', '救死扶伤', '很辛苦', '要懂医学'], A: ['开处方:3', '做手术:2', '坐在诊室里:2', '要读很多年书:1', '挂着听诊器:1'], B: ['给人扎针输液:3', '照顾病人起居:2', '戴小帽子:2', '在病房巡视:1', '女生比较多:1'] },
    { c: '职业', a: '老师', b: '教授', s: ['教书育人', '站在讲台上', '要备课', '有寒暑假', '会布置作业', '学生要尊敬'], A: ['在中小学上班:3', '要管班级纪律:2', '当班主任:3', '找家长谈话:2', '每天批改作业:1'], B: ['在大学任教:3', '带研究生:3', '要发论文:2', '搞科研项目:2', '头发可能不多:1'] },
    { c: '交通', a: '自行车', b: '电动车', s: ['两个轮子', '能载一个人', '上下班代步', '停在车棚里', '要上锁', '容易被偷'], A: ['靠脚蹬:3', '能锻炼身体:2', '共享单车满街:2', '不用充电:2', '环法比赛:3'], B: ['要充电:3', '骑行要戴头盔:2', '外卖小哥标配:2', '跑得比较快:1', '有电瓶:3'] },
    { c: '交通', a: '飞机', b: '高铁', s: ['长途出行', '要提前买票', '要过安检', '速度很快', '有乘务员', '出差常坐'], A: ['在天上飞:3', '遇到气流会颠:2', '要托运行李:1', '起降时耳朵疼:2', '要系安全带:1'], B: ['在轨道上跑:3', '不怎么晚点:1', '站点在市区:1', '车厢能走来走去:1', '和谐号复兴号:3'] },
    { c: '自然', a: '太阳', b: '月亮', s: ['挂在天上', '圆圆的', '会升起落下', '古诗里常写', '很亮', '从东边出来'], A: ['白天才有:2', '晒得人发烫:2', '不能直视:2', '万物生长靠它:2', '光照能发电:2'], B: ['有阴晴圆缺:3', '中秋节要看:3', '晚上才有:2', '上面住着嫦娥:3', '会变成弯弯的:2'] },
    { c: '节日', a: '春节', b: '中秋节', s: ['传统节日', '全家团圆', '要回老家', '有法定假期', '吃特别的食物', '按农历过'], A: ['放鞭炮:2', '发红包:3', '贴春联:3', '守岁到天亮:2', '假期最长:1'], B: ['吃月饼:3', '八月十五:3', '晚上抬头看天:2', '吃柚子:1', '常跟国庆连休:2'] },
    { c: '科技', a: '微信', b: 'QQ', s: ['聊天软件', '腾讯出品', '能发表情包', '能视频通话', '能建群', '几乎人人都有'], A: ['发朋友圈:3', '扫码付款:2', '工作群离不开:1', '爱发语音条:1', '绿色的图标:3'], B: ['企鹅图标:3', '学生时代常用:1', '空间能偷菜:2', '会员点亮图标:2', '等级是星星太阳:2'] },
    { c: '运动', a: '篮球', b: '足球', s: ['球类运动', '团队对抗', '有大球星', '要跑来跑去', '有世界级比赛', '体育课常玩'], A: ['用手运球:3', '个子高占优势:2', '室内木地板上:1', '投进一个两分:2', 'NBA很火:3'], B: ['主要用脚:3', '有守门员:2', '在草坪上比赛:1', '一场九十分钟:2', '国家队让人心碎:2'] },
    { c: '乐器', a: '钢琴', b: '吉他', s: ['一种乐器', '能弹和弦', '需要调音', '学起来费劲', '能弹流行歌', '里面有琴弦'], A: ['黑白键:3', '体积很大:2', '坐着弹:1', '考级很卷:1', '搬家很麻烦:2'], B: ['抱在怀里弹:2', '有六根弦:3', '能背着走:2', '用拨片:2', '弹唱很帅:1'] },
    { c: '日用', a: '口红', b: '指甲油', s: ['化妆用品', '颜色很多', '女生常用', '涂上去的', '大牌很贵', '送礼常见'], A: ['涂在嘴上:3', '吃饭会掉色:2', '小管子旋出来:2', '色号很讲究:1', '会印在杯子上:2'], B: ['涂在手上:3', '味道很刺鼻:2', '要等它晾干:2', '刷子小小的:1', '做美甲用:3'] },
    { c: '职业', a: '警察', b: '保安', s: ['穿制服', '维持秩序', '会巡逻', '要值夜班', '遇事找他们', '带着对讲机'], A: ['能抓坏人:2', '开警车:3', '有执法权:2', '电话是110:3', '要考公务员:2'], B: ['守在小区门口:3', '登记来访人员:2', '商场里也有:1', '坐在岗亭里:2', '大爷居多:1'] },
    { c: '家具', a: '沙发', b: '床', s: ['家具', '软软的', '可以躺着', '放在家里', '能坐人', '买前要试试'], A: ['放在客厅:2', '能坐好几个人:2', '有布艺有皮的:1', '看电视时坐:2', '有扶手靠背:2'], B: ['放在卧室:2', '晚上睡觉用:3', '要换单子被套:2', '有一米五一米八:2', '早上离不开它:1'] },
    { c: '日用', a: '眼镜', b: '墨镜', s: ['戴在脸上', '有镜片镜框', '架在鼻梁上', '款式很多', '怕被压坏', '戴久鼻子有印'], A: ['近视要戴:3', '有度数:3', '上课戴的:1', '起雾很烦:2', '要定期验光:2'], B: ['夏天戴着:2', '防紫外线:2', '镜片黑黑的:3', '戴上很酷:1', '海边度假戴:2'] },
    { c: '动物', a: '熊猫', b: '考拉', s: ['很可爱的动物', '毛茸茸的', '爱睡觉', '动作慢吞吞', '吃植物', '动物园明星'], A: ['黑白配色:3', '吃竹子:3', '国宝:3', '有黑眼圈:2', '四川老家:2'], B: ['澳大利亚的:3', '抱着树:2', '吃桉树叶:3', '一天睡二十小时:1', '灰色的毛:2'] },
    { c: '动物', a: '蜜蜂', b: '蝴蝶', s: ['会飞的昆虫', '春天最多', '在花丛里', '有翅膀', '会采花', '孩子爱看'], A: ['会蜇人:3', '酿出甜东西:3', '嗡嗡响:2', '很勤劳:2', '一窝住一起:2'], B: ['翅膀很漂亮:2', '毛毛虫变来的:3', '梁祝化成它:3', '翩翩起舞:2', '有人做标本:1'] },
    { c: '地点', a: '酒店', b: '民宿', s: ['出门旅游住', '要提前订', '按晚收费', '有床有卫生间', '能在网上评价', '有人帮你开门'], A: ['有前台:2', '大堂很气派:2', '连锁品牌多:2', '刷房卡进门:2', '早餐自助:1'], B: ['房东自己经营:3', '有当地特色:2', '古镇里很多:2', '像住在别人家:2', '可能养着宠物:1'] },
    { c: '交通', a: '地铁', b: '公交', s: ['公共交通', '刷卡或扫码', '早晚高峰很挤', '有固定线路', '每站都停', '票价便宜'], A: ['在地下跑:3', '进站要安检:2', '不怕堵车:2', '换乘走很远:1', '有屏蔽门:2'], B: ['在马路上跑:2', '会堵车:2', '有司机师傅:1', '站牌在路边:2', '有投币箱:3'] },
    { c: '运动', a: '跑步', b: '游泳', s: ['有氧运动', '能减肥', '有比赛项目', '一个人也能练', '要调整呼吸', '很累'], A: ['穿跑鞋:3', '马拉松:3', '操场一圈圈:2', '早上公园常见:1', '膝盖容易伤:2'], B: ['要下水:3', '戴泳镜:3', '蛙泳自由泳:3', '不会就危险:2', '夏天最舒服:1'] },
    { c: '食物', a: '蛋糕', b: '面包', s: ['烘焙出来的', '用面粉做', '甜品店有卖', '软软的', '可以当早餐', '有奶油的'], A: ['过生日吃:3', '插蜡烛:3', '有好几层:2', '要放冰箱:1', '上面有水果:1'], B: ['切片做三明治:2', '法棍很硬:3', '每天早上烤:1', '有全麦的:2', '吐司就是它:3'] },
    { c: '日用', a: '口罩', b: '围巾', s: ['戴在脸附近', '冬天常用', '能保暖', '有各种颜色', '布料做的'], A: ['挡飞沫:3', '医用的那种:2', '挂在耳朵上:2', '疫情时离不开:3', '遮住口鼻:2'], B: ['绕在脖子上:3', '毛线织的:2', '长长一条:2', '能当披肩:1', '系起来很时尚:1'] }
  ];
  var VAGUE = ['挺常见的', '我还挺喜欢', '大家都知道', '看情况吧', '跟生活有关', '说起来话长', '有大有小', '颜色不一定', '价格不好说', '小时候就接触', '哪里都能见到', '用处挺多'];

  // ───────────────────────── AI 角色 ─────────────────────────
  // spec 具体程度偏好 / noise 判断噪声 / gull 易被带节奏 / grudge 记仇 / temp 投票随机性 / intu 卧底时的直觉
  var PERSONAS = [
    { key: 'zhou', name: '老周', color: '#7fb3a6', tag: '谨慎', style: '说话慢、留余地，爱用"可能""吧"', spec: 0.35, noise: 0.5, gull: 0.3, grudge: 0.25, temp: 0.5, intu: 0.75, vagueP: 0.04,
      say: ['{t}吧。', '嗯……{t}。', '我想想，{t}。', '{t}，大概。'],
      pre: ['我谨慎地说一句，', '不好说，但', '先别急，', ''], post: ['，仅供参考。', '。', '，我再观察一下。'] },
    { key: 'mei', name: '小美', color: '#e58fb2', tag: '话痨', style: '热情话多、爱用感叹号和语气词', spec: 0.6, noise: 1.0, gull: 0.6, grudge: 0.45, temp: 1.0, intu: 0.6, vagueP: 0.08,
      say: ['{t}！超有感觉的！', '哎呀就是{t}嘛～', '我跟你们讲，{t}！', '{t}！我上周刚遇到！'],
      pre: ['哎我跟你们讲，', '天哪，', '诶诶诶，', '我憋不住了，'], post: ['，对吧对吧？', '！', '，你们不觉得吗？'] },
    { key: 'qiang', name: '阿强', color: '#f0b44c', tag: '直球', style: '短句、直接、不绕弯', spec: 0.9, noise: 0.6, gull: 0.4, grudge: 0.3, temp: 0.4, intu: 0.55, vagueP: 0.02,
      say: ['{t}。', '{t}，就这。', '一句话：{t}。'],
      pre: ['直说了，', '', '别绕了，'], post: ['。', '，没毛病。', '，投他。'] },
    { key: 'lin', name: '林姐', color: '#b39ddb', tag: '阴阳怪气', style: '讽刺挖苦、爱说"呵""某些人"', spec: 0.5, noise: 0.7, gull: 0.2, grudge: 1.0, temp: 0.6, intu: 0.7, vagueP: 0.05,
      say: ['{t}，懂的都懂。', '呵，{t}呗。', '{t}，某些人可别装不知道。', '这都不知道？{t}。'],
      pre: ['哟，', '呵，', '我就笑笑不说话，', '某些人啊，'], post: ['呢～', '，演技不错嘛。', '，懂的都懂。'] },
    { key: 'bai', name: '小白', color: '#8fc1e3', tag: '跟风', style: '没主见、容易附和别人、爱说"我也觉得"', spec: 0.5, noise: 0.8, gull: 1.0, grudge: 0.2, temp: 0.8, intu: 0.5, vagueP: 0.1,
      say: ['呃……{t}？', '{t}，应该没错吧？', '我、我觉得是{t}。'],
      pre: ['我也觉得，', '我跟大家走，', '那个……', ''], post: ['……吧？', '，我没乱说吧。', '。'] },
    { key: 'sherlock', name: '夏洛', color: '#9ccc65', tag: '推理控', style: '冷静、爱讲逻辑和证据', spec: 0.45, noise: 0.3, gull: 0.15, grudge: 0.1, temp: 0.3, intu: 0.85, vagueP: 0.02,
      say: ['{t}。', '关键词：{t}。', '{t}，这是事实。'],
      pre: ['从逻辑上看，', '证据显示，', '排除法：', ''], post: ['。', '，证毕。', '，概率最高。'] }
  ];

  var REASONS = {
    mismatch: ['{n}说「{d}」，跟我的词对不上', '「{d}」？我这边完全没这回事，{n}有问题', '{n}的「{d}」明显是别的东西'],
    vague: ['{n}说「{d}」太含糊了，像在打太极', '「{d}」等于没说，{n}在藏', '{n}一直说空话'],
    repeat: ['{n}在复读别人的话，自己没东西说？', '{n}抄了别人的描述', '「{d}」别人说过了，{n}心虚'],
    shared: ['{n}说得不痛不痒，谁都能这么说', '{n}的「{d}」太安全了，反而可疑', '{n}在两头讨好'],
    follow: ['大家都在说{n}，我也觉得有问题', '我看{n}的嫌疑最大', '{n}被点名好几次了'],
    grudge: ['{n}刚才怼我，我看是心虚', '{n}乱咬人，转移视线', '谁先咬人谁有鬼，{n}'],
    attack: ['{n}居然怀疑说得最清楚的人，可疑', '{n}在带节奏', '{n}拉人下水的样子很熟练'],
    hunch: ['说不上来，就是觉得{n}不对劲', '直觉告诉我是{n}', '{n}的表情不太对']
  };

  // ───────────────────────── 平衡参数（sim 可改写做前后对比）─────────────────────────
  var BAL = {
    // v2（第二轮再平衡，见 research/05-undercover.md「第二轮」；v1 = 第一轮默认，见 sim/05-undercover.mjs 的 V1）
    evK: 0.18, guessBase: 0.12, guessSlope: 0.4, // 卧底从"听到的平民独有特征"推断平民词的速度 / 猜中概率（玩家"大胆推测卡"也用它）
    aiGuessBoost: 0.5,       // v2：AI 卧底猜平民词的额外命中率（只影响 AI 卧底，用来补偿 guessFrom 规则对 AI 卧底的削弱）
    r1Spec: 0.3,             // 第 1 轮 AI 平民的保守程度
    trustK: 0.35, sharedD: -0.2, noiseK: 2.8, // AI 平民：独有特征带来的信任 / 第 1 轮共享特征的嫌疑（负=略信任）/ 判断噪声（v1=1.8）
    sharedLate: 0.6,         // v2：第 2 轮起，"两边都沾"的描述带来的嫌疑（v1=-0.2）
    streakK: 0.5,            // v2：连续不给具体特征时，嫌疑按 (1+streakK×连续次数) 放大（v1=0）
    boldCard: true,          // 玩家当卧底时是否提供"大胆推测卡"
    warmup: true,            // 第 1 轮只亮票不淘汰
    specShift: -0.1,         // AI 平民整体具体程度偏移
    guessOpts: 4,            // 翻盘猜词的选项数（平民词 + 同类干扰）
    guessFrom: 3,            // v2：卧底在第几轮及以后被投出才有翻盘猜词权（v1=1：任何时候都能翻盘）
    spyWinAt: 2              // v2：存活人数 ≤ 此值且卧底还在 → 卧底胜（v1=3；改成 2 = 多一次真投票）
  };

  // ───────────────────────── 工具 ─────────────────────────
  function len(s) { return Array.from(String(s || '')).length; }
  function gumbel(rng) { return -Math.log(-Math.log(rng() * 0.999998 + 0.000001)); }
  function gauss(rng) { var u = rng() || 1e-9, v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function fill(t, o) { return t.replace(/\{(\w+)\}/g, function (_, k) { return o[k] == null ? '' : o[k]; }); }

  function pairAttrs(p) {
    if (p._attrs) return p._attrs;
    var out = [];
    p.s.forEach(function (t, i) { out.push({ id: 'S' + i, t: t, side: 'S', c: 1 }); });
    ['A', 'B'].forEach(function (side) {
      p[side].forEach(function (x, i) { var m = x.split(':'); out.push({ id: side + i, t: m[0], side: side, c: +m[1] || 2 }); });
    });
    p._attrs = out; return out;
  }
  function attrById(st, id) { var a = pairAttrs(st.pair); for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function allWords() { var w = []; PAIRS.forEach(function (p, i) { w.push({ w: p.a, pi: i, side: 'A', c: p.c }); w.push({ w: p.b, pi: i, side: 'B', c: p.c }); }); return w; }

  // ───────────────────────── 开局 ─────────────────────────
  /** opts: {seed, role:'random'|'spy'|'civ', pairIndex, spyRate} */
  function newGame(opts) {
    opts = opts || {};
    var seed = opts.seed == null ? Math.floor(Math.random() * 1e9) : opts.seed;
    var rng = RNG.make(seed);
    var pi = opts.pairIndex != null ? opts.pairIndex : rng.int(PAIRS.length);
    var pair = PAIRS[pi];
    var civSide = rng.chance(0.5) ? 'A' : 'B', spySide = civSide === 'A' ? 'B' : 'A';
    var role = opts.role || 'random';
    var humanSpy = role === 'spy' ? true : role === 'civ' ? false : rng.chance(opts.spyRate == null ? 0.2 : opts.spyRate);
    var personas = rng.shuffle(PERSONAS).slice(0, 4);
    var players = [{ id: 0, name: '你', human: true, color: '#f5f5f5', persona: null }];
    personas.forEach(function (p, i) { players.push({ id: i + 1, name: p.name, human: false, color: p.color, persona: p }); });
    var spyId = humanSpy ? 0 : 1 + rng.int(4);
    players.forEach(function (p) { p.role = p.id === spyId ? 'spy' : 'civ'; p.side = p.role === 'spy' ? spySide : civSide; p.word = p.side === 'A' ? pair.a : pair.b; p.alive = true; });
    var civWord = civSide === 'A' ? pair.a : pair.b, spyWord = spySide === 'A' ? pair.a : pair.b;
    // 猜词选项：平民词 + 3 个同类干扰（排除卧底词）
    var pool = allWords().filter(function (x) { return x.w !== civWord && x.w !== spyWord; });
    var same = rng.shuffle(pool.filter(function (x) { return x.c === pair.c; })), other = rng.shuffle(pool.filter(function (x) { return x.c !== pair.c; }));
    var nd = Math.max(1, (BAL.guessOpts || 4) - 1);
    var opt = same.slice(0, nd); if (opt.length < nd) opt = opt.concat(other.slice(0, nd - opt.length));
    var options = rng.shuffle([civWord].concat(opt.map(function (x) { return x.w; })));
    var st = {
      seed: seed, rng: rng, pairIndex: pi, pair: pair, civSide: civSide, spySide: spySide, civWord: civWord, spyWord: spyWord,
      players: players, spyId: spyId, round: 0, maxRounds: 5, phase: 'describe', rounds: [], said: {},
      susp: {}, why: {}, pub: {}, stated: {}, thoughts: {}, guessOptions: options, guess: null, winner: null, endReason: '',
      spyMind: { evidence: 0, conf: 0, guessWord: null, est: {} }, offSeen: {}, distractorAttrs: {}
    };
    players.forEach(function (p) {
      st.susp[p.id] = {}; st.why[p.id] = {}; st.pub[p.id] = 0; st.thoughts[p.id] = [];
      players.forEach(function (q) { if (q.id !== p.id) { st.susp[p.id][q.id] = 0; st.why[p.id][q.id] = {}; } });
    });
    st.startOffset = rng.int(5);
    nextRound(st);
    return st;
  }

  function alive(st) { return st.players.filter(function (p) { return p.alive; }); }
  function cur(st) { return st.rounds[st.rounds.length - 1]; }
  function P(st, id) { return st.players[id]; }

  function nextRound(st) {
    st.round++;
    // 怀疑度随时间衰减，让新信息更重要
    st.players.forEach(function (p) { Object.keys(st.susp[p.id]).forEach(function (k) { st.susp[p.id][k] *= 0.8; }); st.pub[p.id] *= 0.5; });
    var al = alive(st), n = al.length, s = (st.startOffset + st.round - 1) % n;
    var order = []; for (var i = 0; i < n; i++) order.push(al[(s + i) % n].id);
    st.rounds.push({ n: st.round, order: order, ti: 0, descs: [], talks: [], talkOrder: null, tti: 0, votes: null, votes2: null, pk: null, eliminated: null, tie: false, cards: null });
    st.phase = 'describe';
  }

  // ───────────────────────── 描述阶段 ─────────────────────────
  function pendingDescriber(st) { var r = cur(st); return st.phase === 'describe' && r.ti < r.order.length ? r.order[r.ti] : -1; }

  function saidByOthers(st, attrId, pid) { var s = st.said[attrId]; return !!(s && s.some(function (x) { return x !== pid; })); }
  function usedBy(st, attrId, pid) { var s = st.said[attrId]; return !!(s && s.indexOf(pid) >= 0); }

  /** 某听者视角下一句描述的"类型"：own(只属于我的词) / shared / mismatch / vague / free */
  function kindFor(listenerSide, d) {
    if (d.side === 'S') return 'shared';
    if (d.side === 'V') return 'vague';
    if (d.side === 'X') return 'free';
    if (d.side === 'O') return 'mismatch';
    return d.side === listenerSide ? 'own' : 'mismatch';
  }

  function pressureOn(st, pid) {
    var prev = st.rounds[st.rounds.length - 2]; if (!prev) return 0;
    var p = 0;
    prev.talks.forEach(function (t) { if (t.suspect === pid) p += 1; });
    if (prev.votes) Object.keys(prev.votes).forEach(function (k) { if (prev.votes[k] === pid) p += 0.5; });
    return p;
  }

  function spyConf(st) { return 1 - Math.exp(-BAL.evK * st.spyMind.evidence); }
  function spyGuessCorrectP(conf) { return BAL.guessBase + BAL.guessSlope * conf; }
  function aiGuessP(conf) { return Math.min(0.95, spyGuessCorrectP(conf) + (BAL.aiGuessBoost || 0)); } // AI 卧底自己的猜词水平（可单独调，不影响玩家）

  function distractorAttrs(st, word) {
    if (st.distractorAttrs[word]) return st.distractorAttrs[word];
    var w = allWords().filter(function (x) { return x.w === word; })[0];
    var p = PAIRS[w.pi];
    var out = pairAttrs(p).filter(function (a) { return a.side === w.side; }).map(function (a) { return a.t; });
    st.distractorAttrs[word] = out; return out;
  }

  /** 本地 AI 描述 → {attrId, text, side, c, think} */
  function localDescribe(st, pid) {
    var me = P(st, pid), ps = me.persona, rng = st.rng, r = cur(st);
    var mine = pairAttrs(st.pair).filter(function (a) { return (a.side === 'S' || a.side === me.side) && !usedBy(st, a.id, pid); });
    var best = null, bestV = -1e9, think = '';
    function consider(cand, v) { if (v > bestV) { bestV = v; best = cand; } }
    if (me.role === 'civ') {
      var threat = Math.min(2, pressureOn(st, pid));
      var target = clamp(ps.spec + BAL.specShift + 0.25 * threat - (st.round === 1 ? BAL.r1Spec : 0), 0, 1);
      mine.forEach(function (a) {
        var lvl = a.side === 'S' ? 0.15 : a.c / 3;
        consider(a, -2 * Math.abs(lvl - target) - (saidByOthers(st, a.id, pid) ? 1.5 : 0) + 0.45 * gumbel(rng));
      });
      if (rng.chance(ps.vagueP)) best = null;
      think = threat >= 1 ? '被点名了，得说具体点自证清白。' : target > 0.6 ? '说具体点，平民一听就懂。' : target < 0.3 ? '先说个通用的，别让卧底摸到底。' : '说个有指向但不太露的。';
    } else {
      var sm = st.spyMind, conf = spyConf(st);
      if (sm.estRound !== st.round) {
        sm.estRound = st.round; sm.est = {};
        var acc = clamp(0.5 + (ps.intu - 0.5) + 0.3 * conf, 0.5, 0.95);
        mine.forEach(function (a) {
          var isS = a.side === 'S', right = rng.chance(acc);
          sm.est[a.id] = (isS === right) ? 0.8 : 0.25; // 直觉判断这条是否"两边都沾"
        });
        if (st.round >= 2 && conf > 0.45) sm.guessWord = rng.chance(aiGuessP(conf)) ? st.civWord : rng.pick(st.guessOptions.filter(function (w) { return w !== st.civWord; }));
      }
      mine.forEach(function (a) {
        var e = saidByOthers(st, a.id, pid) ? 1 : (sm.est[a.id] == null ? 0.5 : sm.est[a.id]);
        consider(a, e * 2.2 - (1 - e) * a.c * 0.8 - (saidByOthers(st, a.id, pid) ? 1.3 : 0) + 0.5 * gumbel(rng));
      });
      if (sm.guessWord && conf > 0.45) {
        // 卧底自以为猜到了平民词：直接描述"平民词"的特征（猜错就会说漏嘴）
        if (sm.guessWord === st.civWord) {
          pairAttrs(st.pair).filter(function (a) { return a.side === st.civSide && !st.said[a.id]; }).forEach(function (a) { consider(a, 1.0 + conf + 0.5 * gumbel(rng) - a.c * 0.15); });
        } else {
          var da = distractorAttrs(st, sm.guessWord).filter(function (t) { return !st.offSeen[t]; });
          da.forEach(function (t) { consider({ id: 'O', t: t, side: 'O', c: 2 }, 1.0 + conf + 0.5 * gumbel(rng) - 0.3); });
        }
      }
      if (0.2 + 0.5 * gumbel(rng) > bestV) best = null;
      think = sm.guessWord ? ('我猜平民词是「' + sm.guessWord + '」（把握 ' + Math.round(conf * 100) + '%），往那边靠。') : '还不知道平民词，挑个看起来两边都沾的。';
    }
    if (!best) {
      var vi = rng.int(VAGUE.length);
      best = { id: 'V' + vi, t: VAGUE[vi], side: 'V', c: 0 };
      if (me.role === 'civ') think = '一时想不到好说的，含糊过去。';
    }
    var line = fill(rng.pick(ps.say), { t: best.t });
    return { attrId: best.id, text: best.t, side: best.side, c: best.c, line: line, think: think };
  }

  /** 玩家本轮的描述卡（不标注类型，由玩家自己判断哪张"既真又不露"） */
  function playerCards(st) {
    var r = cur(st); if (r.cards) return r.cards;
    var me = P(st, 0), rng = st.rng, attrs = pairAttrs(st.pair);
    var unused = attrs.filter(function (a) { return !st.said[a.id]; });
    var shared = rng.shuffle(unused.filter(function (a) { return a.side === 'S'; }));
    var mineOnly = rng.shuffle(unused.filter(function (a) { return a.side === me.side; }));
    var otherOnly = rng.shuffle(unused.filter(function (a) { return a.side !== 'S' && a.side !== me.side; }));
    var cards = [];
    function add(a) { if (a && cards.indexOf(a) < 0) cards.push(a); }
    if (me.role === 'civ') {
      var lo = mineOnly.filter(function (a) { return a.c <= 2; }).sort(function (x, y) { return x.c - y.c; })[0];
      var hi = mineOnly.filter(function (a) { return a.c === 3; })[0] || mineOnly.filter(function (a) { return a !== lo; })[0];
      add(shared[0]); add(lo); add(hi); add(shared[1] || mineOnly[2]);
      if (rng.chance(0.5)) add(otherOnly[0]); // 误导卡：其实不属于你的词
    } else {
      add(shared[0]); add(shared[1]); add(mineOnly[0]); add(mineOnly[1]);
    }
    cards = cards.filter(Boolean).map(function (a) { return { attrId: a.id, text: a.t }; });
    var vi = rng.int(VAGUE.length); cards.push({ attrId: 'V' + vi, text: VAGUE[vi] });
    if (me.role === 'spy') {
      // 附和卡：复述别人说过的一句（如果那句其实是平民独有的特征，复述能混进去，但"复读"本身可疑）
      var heard = [];
      st.rounds.forEach(function (rr) { rr.descs.forEach(function (d) { if (d.pid !== 0 && /^[SAB]/.test(d.attrId) && !usedBy(st, d.attrId, 0)) heard.push(d); }); });
      if (heard.length) { var h = rng.pick(heard); cards.push({ attrId: h.attrId, text: h.text, echo: true }); }
      // 大胆推测卡：按你听到的信息"脑补"平民词的一个特征。听到的越清晰越可能补对；补错就是一句谁都对不上的话
      var conf = spyConf(st);
      if (BAL.boldCard && st.round >= 2 && conf > 0.25) {
        var right = rng.chance(spyGuessCorrectP(conf));
        if (right) { var ca = unused.filter(function (a) { return a.side === st.civSide; }); if (ca.length) { var x = rng.pick(ca); cards.push({ attrId: x.id, text: x.t, bold: true }); } }
        else { var wrong = rng.pick(st.guessOptions.filter(function (w) { return w !== st.civWord; })); var t = rng.pick(distractorAttrs(st, wrong)); cards.push({ attrId: 'O', text: t, bold: true }); }
      }
    }
    r.cards = rng.shuffle(cards);
    return r.cards;
  }

  var STOP = '的了是很有在一个着会能要也都和我你它就吧呢啊嘛这那人东西';
  function grams(s) {
    s = String(s).replace(/[\s\p{P}\p{S}]/gu, '');
    var ch = Array.from(s), bi = [];
    for (var i = 0; i < ch.length - 1; i++) bi.push(ch[i] + ch[i + 1]);
    return { ch: ch.filter(function (c) { return STOP.indexOf(c) < 0; }), bi: bi };
  }
  function simScore(input, target) {
    var a = grams(input), b = grams(target);
    if (!b.bi.length && !b.ch.length) return 0;
    var bh = b.bi.filter(function (x) { return a.bi.indexOf(x) >= 0; }).length;
    var ch = b.ch.filter(function (x) { return a.ch.indexOf(x) >= 0; }).length;
    var recall = 0.65 * (b.bi.length ? bh / b.bi.length : 0) + 0.35 * (b.ch.length ? ch / b.ch.length : 0);
    // v2：再看"输入有多少落在目标里"（精确度）——短输入如「看家」「高冷」能对上「会看家护院」「高冷不爱理人」
    if (a.ch.length < 2) return recall;
    var ah = a.bi.filter(function (x) { return b.bi.indexOf(x) >= 0; }).length;
    var ac = a.ch.filter(function (x) { return b.ch.indexOf(x) >= 0; }).length;
    var prec = 0.65 * (a.bi.length ? ah / a.bi.length : 0) + 0.35 * (ac / a.ch.length);
    return Math.max(recall, 0.85 * prec);
  }

  /** 自由输入（或云端 AI 的描述）→ 匹配词库属性。返回 {ok, err?, attrId, side, c, text} */
  function classifyText(st, pid, text) {
    text = String(text || '').trim().replace(/^["'「“]+|["'」”]+$/g, '');
    if (!text) return { ok: false, err: '描述不能为空' };
    if (len(text) > 15) return { ok: false, err: '最多 15 个字' };
    var me = P(st, pid);
    if (text.indexOf(me.word) >= 0) return { ok: false, err: '不能直接说出自己的词' };
    var other = me.side === 'A' ? st.pair.b : st.pair.a;
    if (text.indexOf(other) >= 0) return { ok: true, attrId: 'X', side: other === st.civWord ? st.civSide : st.spySide, c: 3, text: text, raw: true };
    var best = null, bs = 0;
    pairAttrs(st.pair).forEach(function (a) { var s = simScore(text, a.t); if (s > bs) { bs = s; best = a; } });
    // v2：也和本局别人说过的原话比（云端 AI 的描述是改写过的，标签在 d.attrId 上）——附和/化用别人的话能被识别
    st.rounds.forEach(function (r) { r.descs.forEach(function (d) {
      if (d.pid === pid || !/^[SAB]/.test(d.attrId)) return;
      var s = simScore(text, d.text); if (s > bs) { bs = s; best = attrById(st, d.attrId); }
    }); });
    if (best && bs >= 0.45) return { ok: true, attrId: best.id, side: best.side, c: best.c, text: text, score: +bs.toFixed(2) };
    for (var i = 0; i < VAGUE.length; i++) if (simScore(text, VAGUE[i]) >= 0.6) return { ok: true, attrId: 'V' + i, side: 'V', c: 0, text: text };
    return { ok: true, attrId: 'X', side: 'X', c: 0, text: text };
  }

  /** 提交一条描述并让所有 AI 更新怀疑度。d: {attrId,text,side,c,line?,think?}，src: local/cloud/fallback/human */
  function commitDescribe(st, pid, d, src) {
    var r = cur(st);
    if (pendingDescriber(st) !== pid) throw new Error('不是 ' + pid + ' 的回合');
    if (d.side == null) {
      var a = d.attrId && d.attrId[0] === 'V' ? { side: 'V', c: 0 } : d.attrId === 'O' ? { side: 'O', c: 2 } : attrById(st, d.attrId);
      if (!a) throw new Error('未知属性 ' + d.attrId);
      d.side = a.side; d.c = a.c;
    }
    var repeat = /^[SAB]/.test(d.attrId) && saidByOthers(st, d.attrId, pid);
    if (d.side === 'O') st.offSeen[d.text] = 1;
    var rec = { pid: pid, attrId: d.attrId, text: d.text, line: d.line || d.text, side: d.side, c: d.c || 0, repeat: repeat, src: src || 'local', think: d.think || '' };
    r.descs.push(rec);
    if (/^[SAB]/.test(d.attrId)) (st.said[d.attrId] = st.said[d.attrId] || []).push(pid);
    if (d.think && pid !== 0) st.thoughts[pid].push('第' + st.round + '轮：' + d.think);
    // 卧底收集证据：听到"不属于自己词"的特征越清晰，越能猜出平民词
    var spy = P(st, st.spyId);
    if (pid !== st.spyId && spy.alive) {
      var k = kindFor(st.spySide, rec);
      if (k === 'mismatch' && rec.side !== 'O') st.spyMind.evidence += rec.c;
      else if (k === 'shared') st.spyMind.evidence += 0.3;
    }
    // 平民 AI 更新怀疑度
    st.players.forEach(function (L) {
      if (L.human || L.id === pid || !L.alive) return;
      var ps = L.persona, k = kindFor(L.side, rec), delta = 0, why = null;
      if (k === 'own') { delta = -BAL.trustK * rec.c; why = 'trust'; }
      else if (k === 'shared') { delta = st.round === 1 ? BAL.sharedD : BAL.sharedLate * (1 + BAL.streakK * sharedStreak(st, pid)); why = 'shared'; }
      else if (k === 'mismatch') {
        if (st.rng.chance(0.45 + 0.17 * (rec.c || 2))) { delta = 1.6 + 0.5 * (rec.c || 2); why = 'mismatch'; } else { delta = 0.35; why = 'shared'; }
      } else if (k === 'vague') { delta = 1.1; why = 'vague'; }
      else { delta = 0.7; why = 'vague'; }
      if (repeat) { addWhy(st, L.id, pid, 'repeat', 0.9); delta += 0.9; }
      delta += gauss(st.rng) * ps.noise * BAL.noiseK;
      st.susp[L.id][pid] += delta;
      if (why !== 'trust') addWhy(st, L.id, pid, why, Math.max(0, delta));
    });
    r.ti++;
    if (r.ti >= r.order.length) startDiscuss(st);
    return rec;
  }
  /** 该玩家此前（不含本条）连续说"两边都沾"的次数——一直不肯给具体特征的人越来越可疑 */
  function sharedStreak(st, pid) {
    var n = 0, all = [];
    st.rounds.forEach(function (r) { r.descs.forEach(function (d) { if (d.pid === pid) all.push(d); }); });
    for (var i = all.length - 2; i >= 0; i--) { if (all[i].side === 'S' || all[i].side === 'V' || all[i].side === 'X') n++; else break; }
    return n;
  }
  function addWhy(st, i, j, k, v) { var w = st.why[i][j]; w[k] = (w[k] || 0) + v; }

  // ───────────────────────── 讨论阶段 ─────────────────────────
  function startDiscuss(st) {
    var r = cur(st);
    st.phase = 'discuss';
    r.talkOrder = r.order.filter(function (id) { return !P(st, id).human; });
    if (P(st, 0).alive) r.talkOrder.push(0); // 玩家最后发言，可以借势或反驳
    r.tti = 0;
  }
  function pendingTalker(st) { var r = cur(st); return st.phase === 'discuss' && r.tti < r.talkOrder.length ? r.talkOrder[r.tti] : -1; }

  function topReason(w) {
    var best = 'hunch', bv = 0.3;
    Object.keys(w).forEach(function (k) { if (w[k] > bv) { bv = w[k]; best = k; } });
    return best;
  }
  function lastDescOf(st, pid) { var r = cur(st); for (var i = r.descs.length - 1; i >= 0; i--) if (r.descs[i].pid === pid) return r.descs[i]; return null; }

  function talkLine(st, pid, target, reason) {
    var ps = P(st, pid).persona, rng = st.rng, d = lastDescOf(st, target);
    var body = fill(rng.pick(REASONS[reason] || REASONS.hunch), { n: P(st, target).name, d: d ? d.text : '……' });
    return rng.pick(ps.pre) + body + rng.pick(ps.post);
  }

  /** 本地 AI 讨论发言 → {suspect, reason, line, think} */
  function localTalk(st, pid) {
    var me = P(st, pid), ps = me.persona, rng = st.rng, r = cur(st);
    var cands = alive(st).filter(function (p) { return p.id !== pid; });
    var best = null, bv = -1e9, reason = 'hunch', think = '';
    if (me.role === 'civ') {
      cands.forEach(function (p) { var v = st.susp[pid][p.id] + gumbel(rng) * ps.temp * 0.5; if (v > bv) { bv = v; best = p.id; } });
      reason = topReason(st.why[pid][best]);
      think = '我最怀疑' + P(st, best).name + '（怀疑值 ' + st.susp[pid][best].toFixed(1) + '）。';
    } else {
      var acc = {}; r.talks.forEach(function (t) { if (t.suspect != null) acc[t.suspect] = (acc[t.suspect] || 0) + 1; });
      cands.forEach(function (p) {
        var w = st.why[pid][p.id] || {}, d = lastDescOf(st, p.id), k = d ? kindFor(me.side, d) : 'shared';
        var own = (k === 'vague' || k === 'free' ? 1.1 : 0) + (d && d.repeat ? 0.9 : 0) + (k === 'mismatch' ? (1 - ps.intu) * 2.5 : 0) + (k === 'shared' ? 0.3 : 0);
        var v = 1.2 * (acc[p.id] || 0) + 0.8 * st.pub[p.id] + own + gumbel(rng) * 0.6 * ps.temp;
        if (v > bv) { bv = v; best = p.id; reason = (acc[p.id] || 0) >= 1 && rng.chance(0.6) ? 'follow' : k === 'vague' || k === 'free' ? 'vague' : d && d.repeat ? 'repeat' : k === 'mismatch' ? 'mismatch' : k === 'shared' ? 'shared' : 'hunch'; }
      });
      think = '我是卧底，把火引到' + P(st, best).name + '身上' + (reason === 'follow' ? '，顺着大家的话说最安全。' : '。');
    }
    return { suspect: best, reason: reason, line: talkLine(st, pid, best, reason), think: think };
  }

  /** 提交发言（玩家可 suspect=null 表示不指认） */
  function commitTalk(st, pid, t, src) {
    var r = cur(st);
    if (pendingTalker(st) !== pid) throw new Error('不是 ' + pid + ' 的发言');
    var target = t.suspect;
    if (target != null && (target === pid || !P(st, target) || !P(st, target).alive)) target = null;
    var rec = { pid: pid, suspect: target, reason: t.reason || null, line: t.line || '', src: src || 'local' };
    r.talks.push(rec);
    st.stated[pid] = { target: target, src: rec.src };
    if (t.think && pid !== 0) st.thoughts[pid].push('第' + st.round + '轮讨论：' + t.think);
    if (target != null) {
      st.pub[target] += 1;
      st.players.forEach(function (L) {
        if (L.human || !L.alive || L.id === pid || L.role === 'spy') return;
        var ps = L.persona;
        if (target === L.id) { st.susp[L.id][pid] += ps.grudge * 0.9; addWhy(st, L.id, pid, 'grudge', ps.grudge * 0.9); }
        else if (st.susp[L.id][target] < -0.8) { st.susp[L.id][pid] += 0.6; addWhy(st, L.id, pid, 'attack', 0.6); }
        else { st.susp[L.id][target] += 0.55 * ps.gull; addWhy(st, L.id, target, 'follow', 0.55 * ps.gull); }
      });
    }
    r.tti++;
    if (r.tti >= r.talkOrder.length) { st.phase = 'vote'; }
    return rec;
  }

  // ───────────────────────── 投票阶段 ─────────────────────────
  function voteCandidates(st, voter) {
    var r = cur(st);
    var c = r.pk ? r.pk.slice() : alive(st).map(function (p) { return p.id; });
    return c.filter(function (id) { return id !== voter; });
  }
  function voters(st) {
    var r = cur(st), al = alive(st).map(function (p) { return p.id; });
    if (!r.pk) return al;
    var v = al.filter(function (id) { return r.pk.indexOf(id) < 0; });
    return v.length ? v : al;
  }
  function localVote(st, pid) {
    var me = P(st, pid), ps = me.persona, rng = st.rng, r = cur(st), cands = voteCandidates(st, pid);
    if (!cands.length) return null;
    if (me.role === 'spy') {
      var acc = {}; r.talks.forEach(function (t) { if (t.suspect != null) acc[t.suspect] = (acc[t.suspect] || 0) + 1; });
      return rng.weighted(cands, function (id) { return Math.exp((1.5 * (acc[id] || 0) + st.pub[id] + (st.stated[pid] && st.stated[pid].target === id ? 0.8 : 0)) / Math.max(0.3, ps.temp)); });
    }
    var stated = st.stated[pid];
    if (stated && stated.src === 'cloud' && cands.indexOf(stated.target) >= 0) return stated.target; // 云端发言与投票保持一致
    return rng.weighted(cands, function (id) { return Math.exp((st.susp[pid][id] + (stated && stated.target === id ? 0.8 : 0)) / Math.max(0.25, ps.temp)); });
  }

  /** 结算投票。humanVote: 玩家投的 id（玩家出局或不在投票人中可省略）。返回结果对象 */
  function castVotes(st, humanVote, aiVotes) {
    var r = cur(st);
    if (st.phase !== 'vote') throw new Error('不在投票阶段');
    var vs = voters(st), votes = {}, tally = {};
    vs.forEach(function (id) {
      var v;
      if (id === 0) v = humanVote;
      else v = aiVotes && aiVotes[id] != null ? aiVotes[id] : localVote(st, id);
      var cands = voteCandidates(st, id);
      if (cands.indexOf(v) < 0) v = id === 0 ? cands[0] : localVote(st, id);
      votes[id] = v; tally[v] = (tally[v] || 0) + 1;
      if (v != null) st.pub[v] += 0.5;
    });
    var max = 0, top = [];
    Object.keys(tally).forEach(function (k) { var n = tally[k]; if (n > max) { max = n; top = [+k]; } else if (n === max) top.push(+k); });
    var res = { votes: votes, tally: tally, pk: !!r.pk, eliminated: null, tie: false };
    if (r.pk) r.votes2 = votes; else r.votes = votes;
    if (BAL.warmup && st.round === 1) { res.warmup = true; res.top = top; r.warmup = true; afterRound(st); return res; } // 第 1 轮是试探投票：亮票不淘汰
    if (top.length === 1) {
      eliminate(st, top[0]); res.eliminated = top[0];
    } else if (!r.pk) {
      r.pk = top; res.tie = true; res.pkList = top; // 平票 → PK 加赛：其余人在平票者中再投一次
      return res;
    } else {
      r.tie = true; res.tie = true; res.noOne = true; // 二次平票：本轮无人出局
      afterRound(st);
    }
    return res;
  }

  function eliminate(st, id) {
    var r = cur(st);
    r.eliminated = id; P(st, id).alive = false;
    if (id === st.spyId) {
      if (st.round >= (BAL.guessFrom || 1)) { st.phase = 'guess'; return; }
      return finish(st, 'civ', '卧底第 ' + st.round + ' 轮就被揪出，还没撑到能翻盘的时候');
    }
    afterRound(st);
  }
  function afterRound(st) {
    var al = alive(st), spyAlive = P(st, st.spyId).alive;
    if (!spyAlive) return;
    if (al.length <= BAL.spyWinAt) return finish(st, 'spy', '卧底撑到了最后 ' + BAL.spyWinAt + ' 人');
    if (st.round >= st.maxRounds) return finish(st, 'spy', '回合用尽，卧底没被找出');
    nextRound(st);
  }
  function finish(st, winner, reason) { st.phase = 'over'; st.winner = winner; st.endReason = reason; }

  // ───────────────────────── 卧底翻盘猜词 ─────────────────────────
  function localGuess(st) {
    var conf = spyConf(st), rng = st.rng;
    var sm = st.spyMind;
    if (sm.guessWord && rng.chance(0.7)) return sm.guessWord;
    return rng.chance(aiGuessP(conf)) ? st.civWord : rng.pick(st.guessOptions.filter(function (w) { return w !== st.civWord; }));
  }
  function commitGuess(st, word, src) {
    if (st.phase !== 'guess') throw new Error('不在猜词阶段');
    var ok = word === st.civWord;
    st.guess = { word: word, correct: ok, src: src || 'local' };
    if (ok) finish(st, 'spy', '卧底出局但猜中了平民词「' + st.civWord + '」，翻盘！');
    else finish(st, 'civ', '卧底被投出，且猜错了平民词（猜「' + word + '」）');
  }

  // ───────────────────────── 局末揭晓 ─────────────────────────
  function reveal(st) {
    return st.players.filter(function (p) { return !p.human; }).map(function (p) {
      var top = null, tv = -1e9;
      if (p.role === 'civ') Object.keys(st.susp[p.id]).forEach(function (k) { var v = st.susp[p.id][k]; if (v > tv) { tv = v; top = +k; } });
      var rank = p.role === 'civ' ? Object.keys(st.susp[p.id]).map(function (k) { return { id: +k, name: P(st, +k).name, v: +st.susp[p.id][k].toFixed(1) }; }).sort(function (a, b) { return b.v - a.v; }) : [];
      var pv = st.susp[p.id][0];
      var onYou = p.role === 'civ' ? (pv > 1.2 ? '我一直觉得你很可疑（' + pv.toFixed(1) + '）' : pv < -0.5 ? '我挺信任你的（' + pv.toFixed(1) + '）' : '对你没什么特别看法（' + pv.toFixed(1) + '）') : '';
      return { id: p.id, name: p.name, tag: p.persona.tag, role: p.role, word: p.word, alive: p.alive, thoughts: st.thoughts[p.id].slice(-4), rank: rank, onYou: onYou,
        spyNote: p.role === 'spy' ? ('我对平民词的把握：' + Math.round(spyConf(st) * 100) + '%' + (st.spyMind.guessWord ? '，心里猜的是「' + st.spyMind.guessWord + '」' : '')) : '' };
    });
  }

  // ───────────────────────── 云端 prompt ─────────────────────────
  function pn(st, id) { var p = P(st, id); return p.human ? '玩家' : p.name; } // prompt 里把真人叫「玩家」，避免和 LLM 的「你」混淆
  function historyText(st, upToNow) {
    var lines = [];
    st.rounds.forEach(function (r) {
      lines.push('第' + r.n + '轮描述：' + r.descs.map(function (d) { return pn(st, d.pid) + '「' + d.text + '」'; }).join('；'));
      if (r.talks.length) lines.push('第' + r.n + '轮讨论：' + r.talks.map(function (t) { return pn(st, t.pid) + (t.suspect != null ? '怀疑' + pn(st, t.suspect) : '没表态'); }).join('；'));
      if (r.eliminated != null) lines.push('第' + r.n + '轮出局：' + pn(st, r.eliminated) + '（不是卧底）');
      else if (r.tie) lines.push('第' + r.n + '轮平票，无人出局');
    });
    return lines.join('\n') || '（你是第一个发言的）';
  }
  function personaSys(st, pid) {
    var me = P(st, pid), ps = me.persona;
    var names = alive(st).map(function (p) { return p.id === pid ? p.name + '（你自己）' : pn(st, p.id); }).join('、');
    return '你在玩中文桌游「谁是卧底」，扮演角色「' + me.name + '」，性格：' + ps.tag + '，说话风格：' + ps.style + '。\n' +
      '规则：5 人中 4 个平民拿同一个词，1 个卧底拿一个相近但不同的词。每轮每人用一句话描述自己的词，然后讨论、投票淘汰。\n' +
      '你的词是「' + me.word + '」，你的身份是' + (me.role === 'spy' ? '【卧底】：你不知道平民的词，要从别人的描述里推测，描述时尽量往两边都沾的特征靠，别暴露。' : '【平民】：你不知道谁是卧底，描述要让同伴认出你，又不能太露让卧底猜到你们的词。') + '\n' +
      '场上存活：' + names + '。只输出 JSON，不要任何解释。';
  }
  // ───── 统一语义层（第二轮）─────
  // 云端 LLM 描述时必须先从"标签菜单"里选一个本地语义层的特征标签，再用自己的话说出来；
  // 本地怀疑模型只读标签（attrId/side/c），LLM 的原文只用于显示。代码校验：标签必须在菜单里、文字不得泄词、文字不得比标签"多说"别的特征。
  function hashStr(x) { var h = 2166136261; x = String(x); for (var i = 0; i < x.length; i++) { h ^= x.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function heardDescs(st, pid) {
    var out = [];
    st.rounds.forEach(function (r) { r.descs.forEach(function (d) { if (d.pid !== pid) out.push(d); }); });
    return out;
  }
  /** 该 AI 此刻可选的标签：自己词的特征（共享+独有，不标注哪类）；卧底额外可"附和"听到过的、不属于自己词的说法；以及"含糊带过" */
  function tagMenu(st, pid) {
    var me = P(st, pid);
    var items = pairAttrs(st.pair).filter(function (a) { return (a.side === 'S' || a.side === me.side) && !usedBy(st, a.id, pid); })
      .map(function (a) { return { attrId: a.id, t: a.t, side: a.side, c: a.c, kind: 'own' }; });
    if (me.role === 'spy') {
      var seen = {};
      heardDescs(st, pid).forEach(function (d) {
        if (!/^[SAB]/.test(d.attrId) || d.side === 'S' || d.side === me.side || seen[d.attrId] || usedBy(st, d.attrId, pid)) return;
        seen[d.attrId] = 1;
        items.push({ attrId: d.attrId, t: d.text, side: d.side, c: d.c, kind: 'echo', who: pn(st, d.pid) });
      });
    }
    items.sort(function (x, y) { return hashStr(st.seed + ':' + pid + ':' + st.round + ':' + x.attrId) - hashStr(st.seed + ':' + pid + ':' + st.round + ':' + y.attrId); });
    items.forEach(function (it, i) { it.code = 'k' + (i + 1); });
    items.push({ code: 'v', attrId: 'V0', t: '含糊带过（不给具体特征）', side: 'V', c: 0, kind: 'vague' });
    return items;
  }
  function buildDescribePrompt(st, pid) {
    var me = P(st, pid), menu = tagMenu(st, pid);
    var mine = st.rounds.reduce(function (a, r) { return a.concat(r.descs.filter(function (d) { return d.pid === pid; }).map(function (d) { return d.text; })); }, []);
    var lines = menu.map(function (m) { return m.code + '：' + (m.kind === 'echo' ? '附和' + m.who + '说过的「' + m.t + '」' : m.t + (m.kind === 'own' && saidByOthers(st, m.attrId, pid) ? '（已有人说过，选它=复读，会被怀疑）' : '')); });
    return [
      { role: 'system', content: personaSys(st, pid) },
      { role: 'user', content: '目前记录：\n' + historyText(st) + '\n\n轮到你描述「' + me.word + '」。系统只能通过"特征标签"理解你的话，所以先从下面选一个标签，再用你自己的口吻把它说成一句话：\n' + lines.join('\n') +
        '\n要求：desc 不超过 12 个字，意思必须就是所选标签，不能顺带透露别的特征；不能出现「' + me.word + '」本身' + (mine.length ? '；不能重复你说过的：' + mine.join('、') : '') + '；尽量别和别人说过的撞车。' +
        (me.role === 'spy' ? '你是卧底：挑你觉得"两边都沾"的，或附和别人的说法混进去。' : '你是平民：让同伴认得出，又别太露让卧底猜到词。') +
        '\n输出 {"tag":"标签编号","desc":"描述","think":"不超过 25 字的内心想法"}' }
    ];
  }
  function stripPunct(s) { return String(s || '').replace(/[\s。！？!?，,、“”"'「」…~～]/g, ''); }
  /** 解析云端描述 → {attrId, side, c, text, line, think, tag} 或 null（不合法 → 回退本地）。why 可传入对象收集拒绝原因 */
  function parseDescribe(st, pid, raw, why) {
    why = why || {};
    var j = parseJSONLoose(raw); if (!j || typeof j.desc !== 'string') { why.err = 'json'; return null; }
    var code = String(j.tag == null ? '' : j.tag).trim().toLowerCase();
    var tag = tagMenu(st, pid).filter(function (m) { return m.code === code; })[0];
    if (!tag) { why.err = 'tag'; return null; }
    var desc = j.desc.trim().replace(/^["'「“]+|["'」”]+$/g, '');
    if (!desc || len(stripPunct(desc)) === 0 || len(desc) > 15) { why.err = 'len'; return null; }
    if (desc.indexOf(st.pair.a) >= 0 || desc.indexOf(st.pair.b) >= 0) { why.err = 'leak'; return null; } // 不得说出任一词
    var prev = st.rounds.reduce(function (a, r) { return a.concat(r.descs.map(function (d) { return stripPunct(d.text); })); }, []);
    if (prev.indexOf(stripPunct(desc)) >= 0) { why.err = 'dup'; return null; } // 不得与已有描述完全相同
    // 一致性：文字若明显对上另一个"独有特征"（与标签不同侧），说明 LLM 说的比标签多/不一样 → 拒绝
    var best = null, bs = 0;
    pairAttrs(st.pair).forEach(function (a) { var sc = simScore(desc, a.t); if (sc > bs) { bs = sc; best = a; } });
    if (best && bs >= 0.6 && best.side !== 'S' && best.side !== tag.side) { why.err = 'mismatch'; why.detail = best.t; return null; }
    var think = typeof j.think === 'string' ? Array.from(j.think).slice(0, 40).join('') : '';
    return { attrId: tag.attrId, text: desc, side: tag.side, c: tag.c, line: desc, think: think, tag: tag.code, tagText: tag.t, echo: tag.kind === 'echo' };
  }
  var REASON_HINT = {
    mismatch: '{n}的描述「{d}」和你的词对不上', vague: '{n}的「{d}」太含糊，像在藏', repeat: '{n}在复读别人说过的话', shared: '{n}一直说两边都沾的话，不肯具体',
    follow: '好几个人都在怀疑{n}', grudge: '{n}刚才点名了你', attack: '{n}在怀疑说得最清楚的人', hunch: '说不上来，直觉{n}不对劲'
  };
  /** 讨论：指认谁、为什么由本地语义层决定（plan = localTalk 的结果）；LLM 只负责把这个判断说成符合性格的一句话 */
  function buildTalkPrompt(st, pid, plan) {
    var me = P(st, pid), tgt = P(st, plan.suspect), tn = pn(st, plan.suspect), d = lastDescOf(st, plan.suspect);
    var said = cur(st).talks.map(function (t) { return pn(st, t.pid) + '：' + t.line; }).join('\n');
    var hint = fill(REASON_HINT[plan.reason] || REASON_HINT.hunch, { n: tn, d: d ? d.text : '……' });
    return [
      { role: 'system', content: personaSys(st, pid) },
      { role: 'user', content: '目前记录：\n' + historyText(st) + (said ? '\n本轮已有发言：\n' + said : '') + '\n\n讨论环节。你已经决定指认「' + tn + '」，依据：' + hint + '。' +
        (me.role === 'spy' ? '（你是卧底，这是在甩锅，别露馅。）' : '') + '只用这个依据，不要编新证据，也不要改指别人。' +
        '用你的性格说一句不超过 25 字的发言，可以引用' + tn + '的原话。绝对不能说出「' + me.word + '」这个词——在"谁是卧底"里说出自己的词等于自爆。\n输出 {"line":"发言","think":"不超过 25 字的真实想法"}' }
    ];
  }
  /** 解析云端发言：只接受台词，指认对象沿用 plan；台词含任一词（泄词）/过长/点了别人的名当嫌疑人 → 不合法回退本地模板 */
  function parseTalk(st, pid, raw, plan, why) {
    why = why || {};
    var j = parseJSONLoose(raw); if (!j || typeof j.line !== 'string') { why.err = 'json'; return null; }
    var line = j.line.trim();
    if (!line || len(line) > 40) { why.err = 'len'; return null; }
    if (line.indexOf(st.pair.a) >= 0 || line.indexOf(st.pair.b) >= 0) { why.err = 'leak'; return null; }
    var tgt = P(st, plan.suspect);
    if (!tgt.human && line.indexOf(tgt.name) < 0) {
      var others = alive(st).filter(function (p) { return p.id !== pid && p.id !== plan.suspect && !p.human && line.indexOf(p.name) >= 0; });
      if (others.length) { why.err = 'target'; return null; } // 只点了别人的名 → 与指认不一致
    }
    return { suspect: plan.suspect, reason: plan.reason, line: line, think: plan.think + (typeof j.think === 'string' && j.think ? '（' + Array.from(j.think).slice(0, 30).join('') + '）' : '') };
  }
  function buildGuessPrompt(st) {
    var me = P(st, st.spyId);
    return [
      { role: 'system', content: personaSys(st, st.spyId) },
      { role: 'user', content: '你（卧底）被投出局了，但还有翻盘机会：猜中平民的词就算你赢。\n全部描述：\n' + historyText(st) + '\n\n候选：' + st.guessOptions.join('、') + '（你的词是「' + me.word + '」）。只输出 {"guess":"候选之一"}' }
    ];
  }
  function parseGuess(st, raw) {
    var j = parseJSONLoose(raw); if (!j || typeof j.guess !== 'string') return null;
    var g = j.guess.trim(); return st.guessOptions.indexOf(g) >= 0 ? g : null;
  }
  /** 玩家自由输入的描述 → 云端裁判打"契合度"分 */
  function buildJudgePrompt(st, text) {
    return [
      { role: 'system', content: '你是「谁是卧底」游戏的中立裁判，只输出 JSON。' },
      { role: 'user', content: '描述：「' + text + '」\n词1：' + st.pair.a + '\n词2：' + st.pair.b + '\n分别给这句描述与两个词的契合度打分，0=完全不符，1=勉强，2=符合，3=非常贴切且有指向性。只输出 {"a":数字,"b":数字}' }
    ];
  }
  function parseJudge(st, raw, text) {
    var j = parseJSONLoose(raw); if (!j) return null;
    var a = Number(j.a), b = Number(j.b);
    if (!isFinite(a) || !isFinite(b) || a < 0 || a > 3 || b < 0 || b > 3) return null;
    a = Math.round(a); b = Math.round(b);
    var civFit = st.civSide === 'A' ? a : b, spyFit = st.civSide === 'A' ? b : a, side, c;
    if (civFit >= 2 && spyFit >= 2) { side = 'S'; c = 1; }
    else if (civFit >= 2) { side = st.civSide; c = civFit; }
    else if (spyFit >= 2) { side = st.spySide; c = spyFit; }
    else { side = 'V'; c = 0; }
    return { attrId: 'X', text: text, side: side, c: c, judge: { a: a, b: b } };
  }
  function parseJSONLoose(s) {
    if (typeof s !== 'string') return null;
    s = s.replace(/```(?:json)?/gi, '');
    var a = s.indexOf('{'), b = s.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return null; }
  }

  // ───────────────────────── 自动玩家（冒烟/自测用）─────────────────────────
  /** 用简单策略推进一步（玩家位置），返回是否推进了 */
  function autoStep(st, rng) {
    rng = rng || st.rng;
    if (st.phase === 'describe') {
      var d = pendingDescriber(st); if (d < 0) return false;
      if (d === 0) { var c = rng.pick(playerCards(st)); commitDescribe(st, 0, { attrId: c.attrId, text: c.text }, 'human'); }
      else commitDescribe(st, d, localDescribe(st, d), 'local');
      return true;
    }
    if (st.phase === 'discuss') {
      var t = pendingTalker(st); if (t < 0) return false;
      if (t === 0) { var cs = alive(st).filter(function (p) { return p.id !== 0; }); commitTalk(st, 0, { suspect: rng.chance(0.5) ? rng.pick(cs).id : null }, 'human'); }
      else commitTalk(st, t, localTalk(st, t), 'local');
      return true;
    }
    if (st.phase === 'vote') { var hv = voteCandidates(st, 0); castVotes(st, P(st, 0).alive ? rng.pick(hv) : null); return true; }
    if (st.phase === 'guess') { commitGuess(st, st.spyId === 0 ? rng.pick(st.guessOptions) : localGuess(st), 'local'); return true; }
    return false;
  }

  function validateLibrary() {
    var errs = [];
    PAIRS.forEach(function (p) {
      pairAttrs(p).forEach(function (a) {
        if (a.t.indexOf(p.a) >= 0 || a.t.indexOf(p.b) >= 0) errs.push(p.a + '/' + p.b + ' 属性含词：' + a.t);
        if (len(a.t) > 15) errs.push('过长：' + a.t);
      });
      var na = p.s.length + p.A.length, nb = p.s.length + p.B.length;
      if (na < 8 || na > 15 || nb < 8 || nb > 15) errs.push(p.a + '/' + p.b + ' 属性数 ' + na + '/' + nb);
    });
    return errs;
  }

  function selfTest() {
    var errs = validateLibrary();
    if (errs.length) return { ok: false, errs: errs.slice(0, 5) };
    var games = 0, spyWins = 0, rounds = 0;
    for (var s = 1; s <= 40; s++) {
      var st = newGame({ seed: s, role: s % 3 === 0 ? 'spy' : 'civ' }), guard = 0;
      while (st.phase !== 'over' && guard++ < 500) autoStep(st);
      if (st.phase !== 'over') return { ok: false, err: 'stuck seed ' + s };
      games++; if (st.winner === 'spy') spyWins++; rounds += st.round;
    }
    // prompt 构造与解析
    var g = newGame({ seed: 7, role: 'civ' });
    var pid = pendingDescriber(g) === 0 ? 1 : pendingDescriber(g);
    var msgs = buildDescribePrompt(g, pid);
    var bad = parseDescribe(g, pid, '{"tag":"k1","desc":"' + g.pair.a + '很好吃"}') || parseDescribe(g, pid, '{"tag":"k99","desc":"随便说说"}');
    return { ok: !!msgs.length && bad === null, games: games, spyWinRate: +(spyWins / games).toFixed(2), avgRounds: +(rounds / games).toFixed(2), pairs: PAIRS.length };
  }

  return {
    PAIRS: PAIRS, PERSONAS: PERSONAS, VAGUE: VAGUE,
    BAL: BAL, newGame: newGame, alive: alive, cur: cur, pairAttrs: pairAttrs, kindFor: kindFor,
    pendingDescriber: pendingDescriber, localDescribe: localDescribe, playerCards: playerCards, classifyText: classifyText, commitDescribe: commitDescribe,
    pendingTalker: pendingTalker, localTalk: localTalk, commitTalk: commitTalk,
    voteCandidates: voteCandidates, voters: voters, localVote: localVote, castVotes: castVotes,
    localGuess: localGuess, commitGuess: commitGuess, spyConf: spyConf, spyGuessCorrectP: spyGuessCorrectP,
    reveal: reveal,
    buildDescribePrompt: buildDescribePrompt, parseDescribe: parseDescribe, buildTalkPrompt: buildTalkPrompt, parseTalk: parseTalk, tagMenu: tagMenu, simScore: simScore, sharedStreak: sharedStreak,
    buildGuessPrompt: buildGuessPrompt, parseGuess: parseGuess, buildJudgePrompt: buildJudgePrompt, parseJudge: parseJudge, parseJSONLoose: parseJSONLoose,
    autoStep: autoStep, validateLibrary: validateLibrary, selfTest: selfTest
  };
});
