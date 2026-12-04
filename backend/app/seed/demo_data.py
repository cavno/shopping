from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
from typing import Any
from sqlalchemy.orm import Session

from app.engine.noise_filter import ReviewInput, analyze_review_batch
from app.engine.planner import CATEGORY_CATALOG
from app.engine.sku_matcher import build_canonical_sku_key, compute_offer_price_analysis
from app.models import BrandProfile, PlatformOffer, ProductSKU, ReviewRecord, ShoppingSession
from app.schemas import ScoreWeights


def _days_ago(days: int, hours: int = 0) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days, hours=hours)


def _seed_session_payloads() -> list[dict[str, Any]]:
    monitor_cat = CATEGORY_CATALOG["monitor"]
    vacuum_cat = CATEGORY_CATALOG["robot_vacuum"]
    coffee_cat = CATEGORY_CATALOG["coffee_machine"]

    return [
        # ---------------- Session 1: 27" 4K Monitor ----------------
        {
            "id": "ses_monitor_4k",
            "title": "27寸 4K 办公修图护眼显示器（3500-4500元）",
            "user_query": "预算 3500-4500 元，买一台 27寸 4K 办公+修图护眼显示器，需要 Type-C 一线连 MacBook，不要网红公模贴牌，看重品控和售后省心",
            "category": "monitor",
            "category_label": monitor_cat["label"],
            "budget_min": 3500.0,
            "budget_max": 4500.0,
            "parsed_requirements": {
                "usage_scenarios": ["日常重度办公/文字处理", "摄影后期/色彩敏感设计修图", "长时间盯屏低疲劳护眼", "明确排斥纯贴牌网红溢价与水军爆款"],
                "must_have_specs": monitor_cat["must_have_specs"],
                "dealbreakers": monitor_cat["dealbreakers"],
                "marketing_traps": monitor_cat["marketing_traps"],
                "evaluation_focus": monitor_cat["evaluation_focus"],
                "llm_powered": False,
            },
            "brands": monitor_cat["brands"],
            "skus": [
                {
                    "brand": "戴尔 Dell",
                    "series": "UltraSharp U 系列",
                    "model_code": "U2723QE",
                    "title": "戴尔 UltraSharp U2723QE 27英寸 4K IPS Black 90W Type-C 办公修图显示器",
                    "key_specs": {
                        "面板": "LG IPS Black 2000:1",
                        "分辨率": "3840×2160 4K 60Hz",
                        "色域/色准": "98% DCI-P3 / ΔE<2 出厂校色",
                        "接口": "90W Type-C + RJ45网口 + KVM扩展坞",
                        "保修": "3年高级更换（先行上门换新）",
                    },
                    "reference_msrp": 4299.0,
                    "repeat_buyer_rate": 0.29,
                    "qa_recommend_rate": 0.91,
                    "recent_30d_claimed_sales": 2400,
                    "is_influencer_heavy": False,
                    "summary_verdict": "长周期口碑与售后断层第一，适合注重稳定办公、Mac 一线连扩展与3年省心换新的理性用户；缺点是仅60Hz刷新率且四角偶见轻微IPS辉光。",
                    "pros": ["IPS Black 黑色深邃度明显优于普通 IPS", "自带 90W 供电 + 网口 + 多 USB 扩展坞极省桌面", "3年上门换新售后在 180 天追评中口碑极高"],
                    "cons": ["仅 60Hz 刷新率，不适合高刷游戏", "暗场斜视仍有轻微 IPS Glow 辉光"],
                    "pitfalls": ["注意核对是否为国行带序列号3年保，第三方水货不支持戴尔中国上门换新"],
                    "offers": [
                        ("jd", "戴尔京东自营官方旗舰店", "self_operated", "https://item.jd.com/100033821942.html", "27英寸 4K IPS Black", 4199, 200, 150, 0, 36, 3699),
                        ("tmall", "戴尔官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=6728192031", "27英寸 4K IPS Black", 4299, 300, 100, 0, 36, 3699),
                        ("pdd", "百亿补贴数码品牌好货", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=9821731", "27英寸 4K IPS Black 国行", 3999, 100, 260, 0, 36, 3580),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "回头客 · PLUS", True, True, 185, 5.0, "公司两年前买过一台 U2720Q，这次自己居家办公复购 U2723QE。用了半年多，IPS Black 看代码和修 RAW 暗部确实比老款扎实，实测校色仪 ΔE 平均 1.1。90W Type-C 一根线连 MacBook Pro 同时走千兆网口和键鼠太稳了。唯一不足是 60Hz 刷网页不如高刷顺滑，暗室全黑画面左下角有轻微漏光但不影响正常用。", True, _days_ago(5)),
                        ("jd", "followup_review", "8年戴尔老用户", True, True, 110, 5.0, "使用三个多月追评：每天亮屏 10 小时写代码，DC 调光无频闪，眼睛比之前用的某低价广色域屏舒服很多。上周 USB 下行口偶尔失灵，打戴尔 400 电话直接走高级更换服务，第二天顺丰先送新机上门替换，售后省心度无敌。", True, _days_ago(12)),
                        ("jd", "qa_answer", "已购用户", False, True, 95, 5.0, "问大家实话实说：修图和办公完全够用，Mac 原生缩放很清晰，KVM 切 Windows 和 Mac 很顺手。但如果你打算打 FPS 游戏或者对 HDR 电影期望很高就别买，它就是纯粹的生产力工具。", False, _days_ago(18)),
                        ("tmall", "followup_review", "摄影师回购", True, True, 210, 4.5, "用了 7 个月，第二台戴尔 U 系列。色彩一致性很稳，Lightroom 导出跟 iPad Pro 几乎无色差。缺点是支架虽然稳，但背面接口朝下插线有点反人类，而且没有内置音箱。", True, _days_ago(22)),
                        ("jd", "initial_review", "普通买家", False, True, 4, 4.0, "屏幕素质确实不错，接口全。不过第一台收到右上角发现 1 个暗点，联系京东自营当天直接换货，第二台完美屏。建议收货一定先用纯色图验坏点。", True, _days_ago(30)),
                        ("zhihu", "community_post", "资深后期从业者", False, True, 150, 4.5, "实测 U2723QE 半年总结：静态对比度实测 1850:1 左右，远超普通 NanoIPS 的 850:1；功耗实测 42W，外壳温控正常无电流声。缺点是响应速度偏慢有轻微拖影，只推荐纯办公设计人群。", False, _days_ago(28)),
                        # Realistic noise mixed in (minority)
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "此用户没有填写评价", False, _days_ago(3)),
                        ("pdd", "initial_review", "匿名", False, True, 1, 5.0, "顺丰很快，外箱完整，还没拆封安装，先好评，用了再来追评。", False, _days_ago(4)),
                    ],
                },
                {
                    "brand": "明基 BenQ",
                    "series": "PD 专业设计系列",
                    "model_code": "PD2706UA",
                    "title": "明基 BenQ PD2706UA 27英寸 4K Mac专研设计修图显示器（人体工学悬浮臂）",
                    "key_specs": {
                        "面板": "IPS 1200:1 抗眩光雾面屏",
                        "分辨率": "3840×2160 4K 60Hz",
                        "色域/色准": "95% DCI-P3 / 99% sRGB / M-book模式",
                        "接口": "90W Type-C + 小热盘控制器 + 悬浮支架臂",
                        "保修": "3年官方质保",
                    },
                    "reference_msrp": 4499.0,
                    "repeat_buyer_rate": 0.24,
                    "qa_recommend_rate": 0.86,
                    "recent_30d_claimed_sales": 1100,
                    "is_influencer_heavy": False,
                    "summary_verdict": "Mac 生态色彩一致性与桌面悬浮支架臂体验非常省心，护眼调光稳健；但对比度不如 U2723QE，且非上门先行换新。",
                    "pros": ["M-book 模式与 MacBook 屏幕观感高度接近", "原装桌夹悬浮支架省桌面空间且阻尼顺滑", "小热盘一键切换 sRGB / Display P3 效率高"],
                    "cons": ["暗场对比度弱于 IPS Black", "定价偏贵且日常折扣较少"],
                    "pitfalls": ["购买前确认桌面厚度是否适合夹式支架（部分带横梁书桌无法安装）"],
                    "offers": [
                        ("jd", "明基京东自营旗舰店", "self_operated", "https://item.jd.com/100062910211.html", "27英寸 4K 悬浮支架版", 4499, 250, 150, 0, 36, 3899),
                        ("tmall", "明基官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=7128391001", "27英寸 4K 悬浮支架版", 4599, 300, 100, 0, 36, 3949),
                        ("pdd", "明基品牌授权专卖店", "authorized", "https://mobile.yangkeduo.com/goods.html?goods_id=7731092", "27英寸 4K 悬浮支架版", 4299, 150, 200, 0, 36, 3899),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "UI设计师 · 回头客", True, True, 140, 5.0, "工作室之前买过 PD2705U，今年升级回购 PD2706UA。用了四个多月，最爽的是原装悬浮支架臂和小热盘，切 sRGB/CAD 模式一秒搞定。MacBook Pro 外接 M-book 模式色彩非常接近原屏，无频闪护眼感明显。唯一不足是黑色表现一般，且价格比戴尔贵两百。", True, _days_ago(9)),
                        ("jd", "followup_review", "PLUS会员", False, True, 65, 4.5, "使用两个月追评：屏幕均匀度控制得很好，没有阴阳屏，雾面抗反光在窗边办公很舒服。但是内置喇叭音质只能听个响，而且没有网线口。", True, _days_ago(16)),
                        ("jd", "qa_answer", "已购用户", False, True, 80, 4.5, "问大家回答：纯 Mac 设计修图很推荐，色准省心；如果你桌面靠墙有挡板，注意原装 C 型桌夹可能需要垫木块。", False, _days_ago(20)),
                        ("tmall", "initial_review", "普通买家", False, True, 12, 4.0, "出厂校色报告齐全，实测均匀性不错。不过机身塑料感略重，小热盘是有线的，桌面多一根线有点强迫症难受。", False, _days_ago(25)),
                        # Noise samples
                        ("xiaohongshu", "community_post", "数码好物博主", False, False, 0, 5.0, "#好物推荐 #宝藏好物 明基这款简直是设计师天花板！全能六边形战士没有短板，吊打同价位一切竞品，戳下方链接活动价只要3999，家人们闭眼冲！", True, _days_ago(6)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "宝贝收到了，物流很快，包装很严实，质量非常好，与卖家描述的完全一致，非常满意！", False, _days_ago(7)),
                    ],
                },
                {
                    "brand": "星曜视界（网红公模贴牌）",
                    "series": "极光 MiniLED 爆款线",
                    "model_code": "S27M-PRO",
                    "title": "星曜视界 S27M-PRO 27英寸 4K 160Hz 1152分区 MiniLED 护眼设计电竞全能屏",
                    "key_specs": {
                        "面板": "宣称原厂IPS + 1152分区 MiniLED",
                        "分辨率": "3840×2160 4K 160Hz",
                        "色域": "宣称 99% DCI-P3 / HDR1000",
                        "接口": "90W Type-C + HDMI 2.1",
                        "保修": "1年寄修（需自付部分运费）",
                    },
                    "reference_msrp": 3999.0,
                    "repeat_buyer_rate": 0.04,
                    "qa_recommend_rate": 0.32,
                    "recent_30d_claimed_sales": 12800,
                    "is_influencer_heavy": True,
                    "summary_verdict": "典型“参数怪兽+重投放”网红陷阱：近30天销量高达1.28万且原始评分虚高，但清洗掉 64% 水军/返现/带货评后，90天追评集中爆发黑屏、光晕严重、电流啸叫与售后推诿。",
                    "pros": ["纸面参数极具诱惑力，首发价较低"],
                    "cons": ["90天追评高频反馈唤醒黑屏、电源啸叫与亮点", "文字边缘 MiniLED 光晕明显，办公看字累眼", "过 7 天后售后寄修周期长且坏点认定严苛"],
                    "pitfalls": ["存在明显“先涨价至4399再发800元大额券”的虚标套路", "评论区含大量同时间段雷同水军与好评返现模板"],
                    "offers": [
                        ("tmall", "星曜视界旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=991827361", "27寸 4K MiniLED 旗舰版", 4399, 800, 100, 0, 12, 2999),
                        ("pdd", "百亿补贴星曜专营店", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=9918273", "27寸 4K MiniLED", 3899, 300, 200, 0, 12, 2999),
                        ("jd", "星曜视界第三方专卖店", "third_party", "https://item.jd.com/10098877661.html", "27寸 4K MiniLED", 4299, 650, 0, 0, 12, 2999),
                    ],
                    "reviews": [
                        # Heavy marketing noise, cashback templates, KOL traffic & duplicate water army burst!
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！", True, _days_ago(10, 1)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "做工精细，质量非常好，性价比超高，高端大气上档次，强烈推荐值得入手！", True, _days_ago(10, 2)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家购买！", True, _days_ago(10, 3)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家入手！", True, _days_ago(10, 4)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "收到货立刻试了画面清晰细腻，做工精细非常满意，性价比超高强烈推荐大家下单！", True, _days_ago(10, 5)),
                        ("pdd", "initial_review", "匿名", False, True, 1, 5.0, "五星好评返现50元，凑够十五字，顺丰很快包装严实，还没拆封先好评！", False, _days_ago(11)),
                        ("xiaohongshu", "community_post", "科技数码种草官", False, False, 0, 5.0, "#好物推荐 四千元内年度机皇！六边形战士吊打戴尔明基，京东搜「星曜S27M」领券直降，活动价只要3499闭眼入！", True, _days_ago(9)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "此用户没有填写评价", False, _days_ago(8)),
                        # Genuine long-term followups & Q&A exposing the truth!
                        ("tmall", "followup_review", "已购老实人", False, True, 95, 1.5, "被博主种草买的，用了三个月来更新真实追评：办公看白底黑字 MiniLED 光晕非常刺眼，关掉分区背光后四周漏光严重偏黄；更离谱的是待机经常唤醒黑屏，电源模块有滋滋电流声啸叫，找客服售后推诿说正常现象不给换新，彻底后悔踩雷！", True, _days_ago(6)),
                        ("jd", "followup_review", "真实买家", False, True, 120, 2.0, "四个月追评：品控太差，用了两个月屏幕中间冒出两条亮点，寄修等了 18 天，客服踢皮球说三个亮点以内符合国标拒保。Type-C 供电实测充 Mac 只有 65W 左右还会断连，参数严重虚标。", True, _days_ago(14)),
                        ("tmall", "qa_answer", "已购用户", False, True, 60, 2.0, "问大家真心劝退：办公修图千万别买！sRGB 模式下不能调亮度，默认模式偏色严重发红，刷好评返现卡就塞在箱子里，买大牌稳妥。", False, _days_ago(15)),
                        ("heimao", "complaint", "消费者投诉", False, True, 150, 1.0, "购买 5 个月主板烧毁黑屏，官方客服拒保推诿称潮湿损坏要求自费 1100 元维修，售后极差。", False, _days_ago(20)),
                        ("jd", "initial_review", "实测用户", False, True, 15, 3.0, "客观说玩 HDR 游戏观感确实亮眼，但是办公看表格和修图完全不行，风扇微弱异响加上固件切换输入源经常死机，退货了。", False, _days_ago(22)),
                    ],
                },
            ],
        },
        # ---------------- Session 2: Pet-Friendly Robot Vacuum ----------------
        {
            "id": "ses_robot_vacuum",
            "title": "养宠家庭防缠绕扫拖一体机器人（3500-5000元）",
            "user_query": "家里养了两只掉毛猫，预算 3500-5000 元，想买一台真正不缠猫毛、基站不发臭、避障不瞎撞的扫拖一体机器人，剔除直播间和网红软广",
            "category": "robot_vacuum",
            "category_label": vacuum_cat["label"],
            "budget_min": 3500.0,
            "budget_max": 5000.0,
            "parsed_requirements": {
                "usage_scenarios": ["养猫家庭防缠毛与低噪避障", "高客单价理性选购，优先真实长周期口碑与稳定售后"],
                "must_have_specs": vacuum_cat["must_have_specs"],
                "dealbreakers": vacuum_cat["dealbreakers"],
                "marketing_traps": vacuum_cat["marketing_traps"],
                "evaluation_focus": vacuum_cat["evaluation_focus"],
                "llm_powered": False,
            },
            "brands": vacuum_cat["brands"],
            "skus": [
                {
                    "brand": "石头 Roborock",
                    "series": "P 系列",
                    "model_code": "P20 Pro",
                    "title": "石头 Roborock P20 Pro 0缠绕双锥主刷 扫拖洗烘一体机器人（水箱版）",
                    "key_specs": {
                        "防缠绕方案": "双锥形螺旋胶毛主刷 + 弧形防缠边刷",
                        "基站自清洁": "75℃ 热水洗拖布 + 45℃ 热风烘干 + 可拆卸清洗盘",
                        "越障与避障": "4cm 底盘升降越障 + 结构光+RGB 识别",
                        "版本": "水箱版（可选配上下水）",
                        "保修": "2年官方整机质保",
                    },
                    "reference_msrp": 3999.0,
                    "repeat_buyer_rate": 0.27,
                    "qa_recommend_rate": 0.89,
                    "recent_30d_claimed_sales": 6200,
                    "is_influencer_heavy": False,
                    "summary_verdict": "养宠防缠毛与导航算法综合最稳，90-180天长测追评中零缠毛与底盘越障口碑极佳；注意水箱版需每周手倒污水箱以防异味。",
                    "pros": ["双锥防缠绕主刷实测长发与猫毛几乎零缠绕", "底盘升降过门槛和地毯非常顺畅，建图极稳不丢图", "清洗盘可整块拆下冲洗，彻底解决基站发臭痛点"],
                    "cons": ["机身高度 10.3cm，极低矮沙发底进不去", "污水箱不加除臭模块夏天超过4天会有异味"],
                    "pitfalls": ["购买时核对是否为国补后实付价，水箱版与上下水版价差约 500-600 元勿混看"],
                    "offers": [
                        ("jd", "石头科技京东自营旗舰店", "self_operated", "https://item.jd.com/100112983412.html", "P20 Pro 水箱版", 3999, 100, 580, 0, 24, 3249),
                        ("tmall", "roborock石头官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=819273612", "P20 Pro 水箱版", 3999, 150, 520, 0, 24, 3299),
                        ("pdd", "石头官方授权专卖店", "authorized", "https://mobile.yangkeduo.com/goods.html?goods_id=7738192", "P20 Pro 水箱版", 3899, 80, 560, 0, 24, 3219),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "回头客 · 两猫家庭", True, True, 180, 5.0, "家里第一台石头 T7 用了四年没坏，换代复购 P20 Pro。用了整整半年，每天清扫 95 平米，两只布偶掉毛加上女生掉发，拆开主刷看了三次真的一根没缠，双锥设计确实不是吹的。75度热水洗完烘干无异味，清洗盘可以直接拿去水龙头冲。缺点是机身偏厚钻不进 9cm 电视柜底。", True, _days_ago(4)),
                        ("jd", "followup_review", "PLUS会员", False, True, 95, 4.5, "使用三个月追评：越障能力拯救了我家 2.5cm 推拉门滑轨，以前老扫地机天天卡死。避障能绕开猫粮碗和充电线，建图从来没丢过。不过运行在强力档实测 64dB 稍微有点吵，通常设置离家定时清扫。", True, _days_ago(11)),
                        ("jd", "qa_answer", "已购用户", False, True, 120, 5.0, "问大家真实回复：养猫闭眼上没问题，防缠毛是真的有用，但记得污水箱三天倒一次，再好的机器污水闷一周都会臭。", False, _days_ago(14)),
                        ("zhihu", "community_post", "家电拆机实测", False, True, 100, 4.5, "百日长测总结：石头算法稳定性依旧第一梯队，机械臂贴边覆盖率高，耗材第三方平替也好买不加密。唯一不足是基站体积略大占位置。", False, _days_ago(20)),
                        ("tmall", "initial_review", "普通买家", False, True, 2, 4.0, "快递外箱压扁了一角还好内包装厚实机器完好。初测扫拖干净，静音不错。", False, _days_ago(18)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "物流很快包装严实，颜值很高还没拆封，先好评用了再来追评！", False, _days_ago(5)),
                    ],
                },
                {
                    "brand": "云鲸 Narwal",
                    "series": "逍遥系列",
                    "model_code": "001 Max",
                    "title": "云鲸逍遥 001 Max 双芯双目 AI 避障 扫拖一体机器人（水箱版）",
                    "key_specs": {
                        "防缠绕方案": "气旋导流 0 缠绕滚刷",
                        "基站自清洁": "动态热水洗拖布 + 抑菌尘袋烘干",
                        "越障与避障": "双目 RGB 视觉避障",
                        "噪音": "低噪运行（实测约 55dB）",
                        "保修": "2年官方质保",
                    },
                    "reference_msrp": 4699.0,
                    "repeat_buyer_rate": 0.21,
                    "qa_recommend_rate": 0.78,
                    "recent_30d_claimed_sales": 4800,
                    "is_influencer_heavy": True,
                    "summary_verdict": "拖地静音与双目视觉避障表现优秀，适合木地板和对噪音敏感的家庭；但价格偏高、边角清扫覆盖略弱于双机械臂机型，且小红书种草软广比例偏高。",
                    "pros": ["拖地静音控制非常出色，人在家也不烦躁", "双目避障识别猫砂与数据线精度高", "气旋导流刷防缠毛表现稳定"],
                    "cons": ["无外扩机械臂边刷，墙角积灰偶有残留", "定价在同档偏高，部分配件较贵"],
                    "pitfalls": ["小红书有大量家居颜值种草文，需重点甄别边角清扫与耗材成本"],
                    "offers": [
                        ("jd", "云鲸京东自营旗舰店", "self_operated", "https://item.jd.com/100120981234.html", "001 Max 水箱版", 4699, 200, 620, 0, 24, 3799),
                        ("tmall", "云鲸官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=828391023", "001 Max 水箱版", 4699, 250, 580, 0, 24, 3819),
                        ("pdd", "云鲸品牌百亿补贴店", "authorized", "https://mobile.yangkeduo.com/goods.html?goods_id=8827162", "001 Max 水箱版", 4499, 100, 590, 0, 24, 3780),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "老用户复购", True, True, 130, 4.5, "从 J3 升级复购逍遥 001 Max，用了四个多月。最满意的是真安静，晚上拖地实测 56dB 不影响看电视，识别地上的猫玩具和充电线很准。不过缺点也很明显：墙角没有伸缩边刷偶尔留一点猫砂，而且原装清洁液不便宜。", True, _days_ago(7)),
                        ("jd", "followup_review", "真实买家", False, True, 60, 4.0, "用满两个月追评：气旋刷确实不缠头发，拖木地板水渍控制比之前好。但是卫生间 2.2cm 门槛偶尔爬不上去需要手动放防滑垫。", True, _days_ago(13)),
                        ("jd", "qa_answer", "已购用户", False, True, 75, 4.0, "问大家回答：避障和安静度没得说，就是贵且没有机械臂，如果家里角落多建议对比石头。", False, _days_ago(19)),
                        # Influencer noise samples
                        ("xiaohongshu", "community_post", "奶油风家居博主", False, False, 0, 5.0, "#家居好物 颜值控直接冲！年度机皇没有短板，解放双手提升幸福感，活动价只要3899，戳下方链接领券直降！", True, _days_ago(3)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "主播推荐闭眼冲的，颜值绝绝子，体验感拉满，早买早享受！", True, _days_ago(6)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "宝贝收到了，物流很快，包装很严实，质量非常好，与卖家描述的完全一致。", False, _days_ago(8)),
                    ],
                },
                {
                    "brand": "净逸智家（直播间特供贴牌）",
                    "series": "X99 全能爆款",
                    "model_code": "X99-ULTRA",
                    "title": "净逸智家 X99-ULTRA 22000Pa 超强吸力 全能基站扫拖机器人",
                    "key_specs": {
                        "宣称吸力": "22000Pa（峰值真空度噱头）",
                        "防缠绕": "普通胶毛刷（无主动割毛/锥形防缠）",
                        "基站": "一体式不可拆清洗槽 + 常温风干",
                        "保修": "1年店保",
                    },
                    "reference_msrp": 3699.0,
                    "repeat_buyer_rate": 0.03,
                    "qa_recommend_rate": 0.25,
                    "recent_30d_claimed_sales": 15400,
                    "is_influencer_heavy": True,
                    "summary_verdict": "典型直播间冲量翻车款：虚标 22000Pa 吸力却砍掉核心热风烘干与可拆洗底盘，清洗 67% 刷评/返现噪音后，90天追评集中出现基站发臭、缠毛发、水泵漏水与建图丢失。",
                    "pros": ["直播间满减后标价显得极具诱惑力"],
                    "cons": ["不可拆清洗盘 30 天后积泥发臭严重", "猫毛缠绕主刷需每周手动剪毛", "90天追评高频反馈基站漏水与 APP 断连"],
                    "pitfalls": ["展示近 30 天销量超 1.5 万，但评论区充斥雷同水军与好评返现模板"],
                    "offers": [
                        ("tmall", "净逸智家旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=91928374", "X99-ULTRA 旗舰水箱版", 4299, 900, 200, 0, 12, 2499),
                        ("pdd", "净逸直播间专营店", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=919283", "X99-ULTRA 水箱版", 3599, 300, 200, 0, 12, 2499),
                    ],
                    "reviews": [
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "在达人直播间下单的，颜值绝绝子，家人们闭眼冲，解放双手真香警告！", True, _days_ago(8, 1)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "吸力超级大打扫很干净，解放双手提升幸福感，做工精细性价比超高强烈推荐！", True, _days_ago(8, 2)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "吸力超级大打扫很干净，解放双手提升幸福感，做工精细性价比超高值得入手！", True, _days_ago(8, 3)),
                        ("pdd", "initial_review", "匿名", False, True, 1, 5.0, "为了好评返现30元凑够十五字，物流很快包装好，还没用先好评！", False, _days_ago(9)),
                        ("xiaohongshu", "community_post", "好物种草达人", False, False, 0, 5.0, "#好物推荐 22000Pa吸力吊打同价位！同价位无敌没有短板，淘宝搜「净逸X99」领券直降！", True, _days_ago(7)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "默认好评", False, _days_ago(6)),
                        # Real negative long-term reviews
                        ("tmall", "followup_review", "养猫踩坑用户", False, True, 90, 1.5, "三个月血泪追评：千万别信 22000Pa 宣传，滚刷缠毛发严重到一周要拿剪刀剪两次，最恶心的是基站底座不可拆卸，常温根本烘不干，一个月就开始发臭长霉！客服敷衍推诿说自己刷。", True, _days_ago(5)),
                        ("pdd", "followup_review", "真实买家", False, True, 110, 1.5, "用了不到四个月基站水泵漏水把木地板泡翘了，建图隔三差五丢图乱撞家具，噪音实测 74dB 像拖拉机一样吵，返修寄过去半个月还没修好。", True, _days_ago(10)),
                        ("tmall", "qa_answer", "已购用户", False, True, 45, 2.0, "问大家劝退：谁买谁后悔，宣传不符参数虚标，里面还夹着好评返现卡片，加点钱买大牌吧。", False, _days_ago(12)),
                    ],
                },
            ],
        },
        # ---------------- Session 3: Semi-Auto Espresso Machine ----------------
        {
            "id": "ses_coffee_espresso",
            "title": "家用进阶 58mm 半自动意式咖啡机（2500-4500元）",
            "user_query": "每天两杯热拿铁和冰美式，预算 2500-4500 元，想要 58mm 商用冲煮头、温控稳、打奶泡干蒸汽足的意式半自动咖啡机，不要小红书奶油风玩具机",
            "category": "coffee_machine",
            "category_label": coffee_cat["label"],
            "budget_min": 2500.0,
            "budget_max": 4500.0,
            "parsed_requirements": {
                "usage_scenarios": ["日常奶咖/拿铁高频蒸汽打奶", "快捷稳定意式浓缩/美式", "明确排斥纯贴牌网红溢价与水军爆款"],
                "must_have_specs": coffee_cat["must_have_specs"],
                "dealbreakers": coffee_cat["dealbreakers"],
                "marketing_traps": coffee_cat["marketing_traps"],
                "evaluation_focus": coffee_cat["evaluation_focus"],
                "llm_powered": False,
            },
            "brands": coffee_cat["brands"],
            "skus": [
                {
                    "brand": "格米莱 Gemilai",
                    "series": "CRM3145 家用旗舰线",
                    "model_code": "CRM3145",
                    "title": "格米莱 Gemilai CRM3145 58mm商用冲煮头 PID双加热半自动意式咖啡机",
                    "key_specs": {
                        "冲煮口径": "58mm 商用标准牛角手柄 + 饱和式加热冲煮头",
                        "加热系统": "独立冲煮锅炉 + 独立蒸汽加热块（同步萃取打奶）",
                        "温控与压力": "PID 数显控温 + 9bar 稳压表 + 可调预浸泡",
                        "水箱": "2.5L 可拆水箱",
                        "保修": "2年官方整机保修",
                    },
                    "reference_msrp": 3299.0,
                    "repeat_buyer_rate": 0.25,
                    "qa_recommend_rate": 0.88,
                    "recent_30d_claimed_sales": 1950,
                    "is_influencer_heavy": False,
                    "summary_verdict": "3000元档最扎实的硬核实用派：58mm 生态+PID+独立蒸汽可同时萃取与打奶，长周期追评稳定度高；需另配一台入门平刀/锥刀磨豆机。",
                    "pros": ["双加热系统打奶泡蒸汽干燥有力，30秒出绵密奶泡无需等待降温", "PID 实测连续出杯水温波动在 ±1℃ 内，9bar 萃取稳定", "58mm 通用配件极多，国产配件维修成本低"],
                    "cons": ["外观偏工业硬朗，不锈钢接水盘易留指纹划痕", "机身不含磨豆机，需预留独立磨豆机预算与桌面空间"],
                    "pitfalls": ["新手易因磨豆细度不对误以为压力不够，建议搭配稳定可调磨豆机使用"],
                    "offers": [
                        ("jd", "格米莱京东自营旗舰店", "self_operated", "https://item.jd.com/100084912345.html", "CRM3145 标配版", 3299, 200, 260, 0, 24, 2799),
                        ("tmall", "格米莱官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=748291023", "CRM3145 标配版", 3399, 300, 200, 0, 24, 2829),
                        ("pdd", "格米莱品牌授权专营店", "authorized", "https://mobile.yangkeduo.com/goods.html?goods_id=6628191", "CRM3145 标配版", 3099, 120, 220, 0, 12, 2749),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "咖啡老手 · 回头客", True, True, 200, 5.0, "从 3005E 升级复购 CRM3145，用了快七个月每天两杯热拿铁。PID 设定 93℃ 实测出品非常稳定，独立蒸汽打 200ml 牛奶 28 秒就能出丝滑微奶泡，比单锅炉爽太多了。唯一小遗憾是不锈钢接水盘太容易刮花，开机预热要等大概 3 分钟。", True, _days_ago(6)),
                        ("jd", "followup_review", "PLUS会员", False, True, 105, 4.5, "使用三个半月追评：配了一台 64mm 平刀磨豆机，58mm 无底手柄观察通道效应很清晰，油脂绵密。期间冲煮头胶圈老化发硬，找官旗售后 25 块钱买了原厂硅胶圈自己 2 分钟换好，配件便宜透明很省心。", True, _days_ago(13)),
                        ("jd", "qa_answer", "已购用户", False, True, 90, 5.0, "问大家实答：只要你愿意单独买台磨豆机，这台 3000 价位基本没有对手，蒸汽够干，拉花练两周就能出图。", False, _days_ago(16)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "物流很快包装严实，颜值不错还没开机，先五星好评！", False, _days_ago(5)),
                    ],
                },
                {
                    "brand": "铂富 Breville",
                    "series": "870 经典研磨一体",
                    "model_code": "BES870",
                    "title": "铂富 Breville BES870 家用研磨一体半自动意式咖啡机（54mm PID）",
                    "key_specs": {
                        "冲煮口径": "54mm 不锈钢冲煮头",
                        "加热系统": "精密 PID 控温加热块 + 内置锥刀磨豆机",
                        "优势": "一体化极省桌面空间、工业质感优秀",
                        "保修": "2年国行质保（注意区分水货）",
                    },
                    "reference_msrp": 4699.0,
                    "repeat_buyer_rate": 0.22,
                    "qa_recommend_rate": 0.80,
                    "recent_30d_claimed_sales": 1400,
                    "is_influencer_heavy": False,
                    "summary_verdict": "桌面集成度与工业设计标杆，适合不想折腾分体磨豆机、主打中深烘奶咖的家庭；但 54mm 口径与单加热切换蒸汽效率不如格米莱 3145。",
                    "pros": ["研磨一体省空间、预热快、机身拉丝不锈钢质感极佳", "耐用性经过多年市场检验，故障率低"],
                    "cons": ["单加热系统萃取完切蒸汽需要等待约 20 秒，蒸汽略湿", "54mm 配件生态不如 58mm，且内置磨豆机磨浅烘豆吃力"],
                    "pitfalls": ["拼多多低价链接常见欧版/澳版水货（非国行 220V 插头或无国行保修），务必核对！"],
                    "offers": [
                        ("jd", "铂富京东自营旗舰店", "self_operated", "https://item.jd.com/100029182736.html", "BES870 国行银色", 4599, 250, 200, 0, 24, 3999),
                        ("tmall", "Breville铂富官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=612839102", "BES870 国行银色", 4699, 300, 150, 0, 24, 3999),
                        ("pdd", "跨境电器专营店（注意保修）", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=612839", "BES870 欧版代购", 3699, 100, 0, 0, 6, 3550),
                    ],
                    "reviews": [
                        ("jd", "followup_review", "回头客", True, True, 240, 4.5, "用了八个月追评：对于每天早上赶时间出门的打工人来说，研磨一体真的太省心了，不用摆两台机器。机器做工非常扎实没出过故障，每天做两杯中深烘拿铁很稳。不足是蒸汽确实偏慢且有点水汽，还有自带磨豆机残粉大概 1.5g。", True, _days_ago(8)),
                        ("jd", "qa_answer", "已购用户", False, True, 120, 4.0, "问大家实答：买国行省心，别贪便宜买水货坏了没地方修。如果以后想进阶玩浅烘豆建议还是分体机。", False, _days_ago(15)),
                        ("xiaohongshu", "community_post", "精致生活博主", False, False, 0, 5.0, "#宝藏好物 咖啡角颜值天花板！早买早享受体验感拉满，家人们闭眼入！", True, _days_ago(7)),
                    ],
                },
                {
                    "brand": "慕白轻奢（奶油风网红贴牌）",
                    "series": "复古 20bar 网红系列",
                    "model_code": "MB-20BAR",
                    "title": "慕白轻奢 MB-20BAR 奶油风意式半自动咖啡机 20bar高压萃取 家用咖啡角神器",
                    "key_specs": {
                        "冲煮口径": "51mm 非标轻质铝手柄（无三通泄压阀）",
                        "加热系统": "入门单加热块（无 PID 温控）",
                        "宣称压力": "20bar 意式高压泵（营销噱头）",
                        "保修": "1年店保",
                    },
                    "reference_msrp": 2599.0,
                    "repeat_buyer_rate": 0.02,
                    "qa_recommend_rate": 0.20,
                    "recent_30d_claimed_sales": 9600,
                    "is_influencer_heavy": True,
                    "summary_verdict": "高溢价颜值收割机：本质是成本数百元的 51mm 玩具结构贴奶油风外壳卖两千多；清洗 62% 社媒软广与刷评后，真实用户普遍吐槽无泄压喷粉、温控漂移与三个月漏水。",
                    "pros": ["奶油白复古外壳拍照上镜"],
                    "cons": ["无三通泄压阀，萃完拔手柄热粉泥直接喷溅", "无 PID 温控，实测水温忽高忽低苦涩刺喉", "蒸汽喷水严重打不出绵密奶泡，三个月密封圈漏水"],
                    "pitfalls": ["“20bar高压”属于典型误导话术，意式浓缩标准仅需稳定 9bar"],
                    "offers": [
                        ("tmall", "慕白轻奢旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=98271625", "奶油白 20bar 礼盒装", 2999, 600, 0, 0, 12, 1899),
                        ("pdd", "慕白品牌直营店", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=982716", "奶油白 20bar", 2499, 200, 0, 0, 12, 1899),
                    ],
                    "reviews": [
                        ("xiaohongshu", "community_post", "咖啡角博主", False, False, 0, 5.0, "#好物推荐 #家居好物 奶油风咖啡角绝绝子！20bar高压吊打同价位，性价比之王没有短板，点击下方链接活动价只要2399闭眼冲！", True, _days_ago(4)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "小红书刷到直接下单的，颜值绝绝子，摆在厨房质感拉满，姐妹们闭眼入！", True, _days_ago(6, 1)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "颜值超高做工精细，摆在家里高端大气上档次，性价比超高强烈推荐！", True, _days_ago(6, 2)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "颜值超高做工精细，摆在家里高端大气上档次，性价比超高值得入手！", True, _days_ago(6, 3)),
                        ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "好评返现20元，凑够十五字，顺丰很快包装很好，送的配件齐全！", False, _days_ago(7)),
                        # Genuine negative followups
                        ("tmall", "followup_review", "踩雷买家", False, True, 95, 1.5, "被小红书种草买的，三个月真实追评彻底拔草：没有泄压阀每次卸手柄咖啡渣糊满墙，水温极不稳定萃出来又酸又苦，蒸汽管一直在喷水根本打不出奶泡，用了不到百天冲煮头开始漏水，2000多买了个摆件纯智商税！", True, _days_ago(5)),
                        ("tmall", "qa_answer", "已购用户", False, True, 60, 1.5, "问大家真心劝退：别看 20bar 宣传，51mm 轻飘飘塑料感手柄，只适合拍照，真喝咖啡买格米莱或铂富。", False, _days_ago(11)),
                        ("heimao", "complaint", "消费者投诉", False, True, 120, 1.0, "机器漏水找售后，客服敷衍推诿说密封圈属于耗材拒保，维修费报价 480 元。", False, _days_ago(15)),
                    ],
                },
            ],
        },
    ]


def ensure_seed_data(db: Session) -> None:
    """Seeds realistic 3C & Home Appliance benchmark sessions on first startup if DB is empty."""
    existing = db.query(ShoppingSession).count()
    if existing > 0:
        return

    default_weights = ScoreWeights().model_dump()
    for sess_data in _seed_session_payloads():
        session = ShoppingSession(
            id=sess_data["id"],
            title=sess_data["title"],
            user_query=sess_data["user_query"],
            category=sess_data["category"],
            category_label=sess_data["category_label"],
            budget_min=sess_data["budget_min"],
            budget_max=sess_data["budget_max"],
            parsed_requirements_json=json.dumps(sess_data["parsed_requirements"], ensure_ascii=False),
            weights_json=json.dumps(default_weights, ensure_ascii=False),
            status="ready",
        )
        db.add(session)

        for b in sess_data["brands"]:
            db.add(
                BrandProfile(
                    session_id=session.id,
                    brand_name=b["brand_name"],
                    tier=b["tier"],
                    oem_risk_score=b["oem_risk_score"],
                    key_series_json=json.dumps(b["key_series"], ensure_ascii=False),
                    marketing_noise_notes=b["marketing_noise_notes"],
                    aftersales_summary=b["aftersales_summary"],
                )
            )

        for sku_d in sess_data["skus"]:
            canonical_key, brand_disp, model_code = build_canonical_sku_key(
                brand=sku_d["brand"],
                model_code=sku_d["model_code"],
                title=sku_d["title"],
            )
            sku = ProductSKU(
                session_id=session.id,
                canonical_key=canonical_key,
                brand=brand_disp,
                series=sku_d["series"],
                model_code=model_code,
                title=sku_d["title"],
                category=sess_data["category"],
                key_specs_json=json.dumps(sku_d["key_specs"], ensure_ascii=False),
                reference_msrp=sku_d["reference_msrp"],
                repeat_buyer_rate=sku_d["repeat_buyer_rate"],
                qa_recommend_rate=sku_d["qa_recommend_rate"],
                recent_30d_claimed_sales=sku_d["recent_30d_claimed_sales"],
                is_influencer_heavy=sku_d["is_influencer_heavy"],
                summary_verdict=sku_d["summary_verdict"],
                pros_json=json.dumps(sku_d["pros"], ensure_ascii=False),
                cons_json=json.dumps(sku_d["cons"], ensure_ascii=False),
                pitfalls_json=json.dumps(sku_d["pitfalls"], ensure_ascii=False),
            )
            db.add(sku)
            db.flush()

            for (
                plat,
                shop_name,
                shop_type,
                url,
                spec_txt,
                listed,
                coupon,
                subsidy,
                ship,
                warranty,
                hist_low,
            ) in sku_d["offers"]:
                pa = compute_offer_price_analysis(
                    platform=plat,
                    shop_type=shop_type,
                    listed_price=listed,
                    coupon_discount=coupon,
                    platform_subsidy=subsidy,
                    shipping_fee=ship,
                    warranty_months=warranty,
                    historical_low_price=hist_low,
                )
                db.add(
                    PlatformOffer(
                        sku_id=sku.id,
                        platform=plat,
                        shop_name=shop_name,
                        shop_type=shop_type,
                        item_url=url,
                        raw_title=sku_d["title"],
                        sku_spec_text=spec_txt,
                        listed_price=listed,
                        coupon_discount=coupon,
                        platform_subsidy=subsidy,
                        shipping_fee=ship,
                        warranty_months=warranty,
                        warranty_value_adjustment=pa.warranty_value_adjustment,
                        effective_price=pa.effective_price,
                        historical_low_price=hist_low,
                        price_inflation_flag=pa.price_inflation_flag,
                        captured_source="seed",
                    )
                )

            # Run ALL reviews through the REAL batch anti-noise engine!
            review_inputs = [
                ReviewInput(
                    platform=r[0],
                    source_type=r[1],
                    author_tag=r[2],
                    is_repeat_buyer=r[3],
                    is_verified_purchase=r[4],
                    days_after_purchase=r[5],
                    rating=r[6],
                    content=r[7],
                    has_media=r[8],
                    review_time=r[9],
                )
                for r in sku_d["reviews"]
            ]
            audits = analyze_review_batch(review_inputs)
            for inp, aud in zip(review_inputs, audits):
                db.add(
                    ReviewRecord(
                        sku_id=sku.id,
                        platform=inp.platform,
                        source_type=inp.source_type,
                        author_tag=inp.author_tag,
                        is_repeat_buyer=inp.is_repeat_buyer,
                        is_verified_purchase=inp.is_verified_purchase,
                        days_after_purchase=inp.days_after_purchase,
                        rating=inp.rating,
                        content=inp.content,
                        has_media=inp.has_media,
                        review_time=inp.review_time,
                        is_noise=aud.is_noise,
                        noise_score=aud.noise_score,
                        noise_tags_json=json.dumps(aud.noise_tags, ensure_ascii=False),
                        noise_reasons_json=json.dumps(aud.noise_reasons, ensure_ascii=False),
                        signal_tags_json=json.dumps(aud.signal_tags, ensure_ascii=False),
                        defect_category=aud.defect_category,
                        sentiment_polarity=aud.sentiment_polarity,
                        information_weight=aud.information_weight,
                    )
                )

    db.commit()
