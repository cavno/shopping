from __future__ import annotations

from datetime import datetime, timedelta, timezone
import re
from typing import Any
from sqlalchemy.orm import Session

from app.engine.llm_client import chat_json


def _ago(days: int, hours: int = 0) -> datetime:
    return datetime.now(timezone.utc) - timedelta(days=days, hours=hours)


CATEGORY_CATALOG: dict[str, dict[str, Any]] = {
    "monitor": {
        "label": "3C 显示器",
        "keywords": ["显示器", "4k", "护眼屏", "修图屏", "电竞屏", "miniled", "oled", "ips"],
        "default_budget": (2000.0, 4800.0),
        "must_have_specs": [
            "面板工艺与真实对比度（IPS Black / 友达或 LG 原厂背光模组，避开盲盒混用面板）",
            "出厂校色 ΔE < 2 与真实 sRGB/DCI-P3 色域缩限模式",
            "DC 调光无频闪 + 硬件级低蓝光（而非软件发黄护眼）",
            "全功能 Type-C 反向供电（65W-90W）与人体工学升降支架",
            "至少 3 年质保及亮点/坏点保修政策（优先上门换新）",
        ],
        "dealbreakers": [
            "未注明面板厂家的“参数怪兽”贴牌机型（易出现阴阳屏、严重漏光、背光频闪）",
            "电源适配器外置且有高频电流啸叫通病的批次",
            "仅靠小红书/B站恰饭评测推流、但 90 天追评集中反馈花屏/断联的机型",
        ],
        "marketing_traps": [
            "虚标“电影级广色域”却无 sRGB 缩限，Windows 日常看图过饱和刺眼",
            "拿峰值局部亮度冒充持续全屏亮度，HDR400 几乎无实用价值",
            "网红品牌把公模方案刷高分参数，压低品控和三年后售后履约成本",
        ],
        "evaluation_focus": ["面板均匀性与品控一致性", "长期使用护眼与供电稳定性", "3年售后换新履约率", "跨平台同型号真实到手价"],
        "brands": [
            {
                "brand_name": "戴尔 Dell",
                "tier": "tier1_engineering",
                "oem_risk_score": 10,
                "key_series": [
                    {"series_name": "UltraSharp U 系列", "positioning": "办公/设计旗舰标杆", "pros": "做工与接口扩展性极强，3年先行上门换新售后省心", "cons": "新品溢价较高，建议等活动或京东自营大促", "recommended": True},
                    {"series_name": "P 系列", "positioning": "商用中端办公", "pros": "稳定耐用、接口全", "cons": "色域与对比度不如 U 系列", "recommended": True},
                ],
                "marketing_noise_notes": "很少做铺天盖地的网红带货，B站和知乎评测多为老用户长期复盘；注意分辨 U 系列与廉价 S/SE 系列。",
                "aftersales_summary": "国内显示器售后第一梯队，UltraSharp 系列支持 3 年高级更换服务（先寄新机上门替换）。",
            },
            {
                "brand_name": "明基 BenQ",
                "tier": "tier1_engineering",
                "oem_risk_score": 12,
                "key_series": [
                    {"series_name": "PD 专业设计系列", "positioning": "Mac/设计师校色专精", "pros": "出厂色彩一致性与 Mac M-book 模式口碑扎实，护眼调光成熟", "cons": "性价比不突出，接口不如戴尔 U 系列激进", "recommended": True},
                    {"series_name": "RD 编程护眼系列", "positioning": "重度码农/文字工作", "pros": "抗反光涂层和夜间背光灯实用", "cons": "定价偏贵", "recommended": True},
                ],
                "marketing_noise_notes": "存在一定知乎/小红书“护眼”垂类投放，需重点区分真实码农长期追评与单边种草软文。",
                "aftersales_summary": "3 年质保，售后响应稳定，但非上门先行换新。",
            },
            {
                "brand_name": "LG",
                "tier": "tier1_engineering",
                "oem_risk_score": 14,
                "key_series": [
                    {"series_name": "UltraFine / UP / UN 系列", "positioning": "原厂面板主力线", "pros": "自家面板供应稳定，色彩通透", "cons": "部分中端机型支架较素，售后网点覆盖不如戴尔", "recommended": True},
                ],
                "marketing_noise_notes": "型号命名繁杂（UP850/UN880/UQ850 等），同尺寸不同年份易混淆，跨平台比价务必核对完整型号。",
                "aftersales_summary": "官方联保 3 年，京东自营体验明显好于第三方渠道。",
            },
            {
                "brand_name": "某网红公模品牌（警惕类）",
                "tier": "oem_influencer",
                "oem_risk_score": 82,
                "key_series": [
                    {"series_name": "高刷 MiniLED 网红爆款线", "positioning": "堆料低价+强社交投放", "pros": "纸面参数亮眼、首发价低", "cons": "批次品控波动大、固件小毛病多、90天追评常见亮点/唤醒黑屏", "recommended": False},
                ],
                "marketing_noise_notes": "高频在抖音直播间、B站腰部评测、小红书好物清单以“吊打四千元大牌”话术导流，首评返现晒图占比高。",
                "aftersales_summary": "多依赖寄修，过 7 天无理由后遇轻微漏光/坏点易触发“符合国标不予换新”扯皮。",
            },
        ],
    },
    "robot_vacuum": {
        "label": "扫拖一体机器人",
        "keywords": ["扫地机", "扫拖", "机器人", "洗地", "基站", "宠物毛", "防缠绕", "上下水"],
        "default_budget": (3000.0, 5500.0),
        "must_have_specs": [
            "主动防缠绕主刷/割毛结构（养宠家庭刚需，避免每周手动拆刷剪毛）",
            "基站自清洁能力（热水洗拖布 + 热风烘干 + 易拆洗底盘，杜绝 30 天后基站发臭）",
            "结构光/RGB 混合避障与低矮家具越障能力",
            "水箱版 vs 自动上下水版（务必确认家中预留进排水条件，两版本跨平台价差大）",
        ],
        "dealbreakers": [
            "基站清洗盘不可拆卸、积泥发臭的设计通病",
            "避障算法不成熟，高频缠绕数据线或把宠物粪便抹全屋",
            "耗材加密/绑定高价原装清洁液导致长期持有成本飙升",
        ],
        "marketing_traps": [
            "盲目卷纸面吸力（10000Pa vs 18000Pa），实际体验瓶颈在风道密封与防缠绕而非峰值真空度",
            "直播间大V狂推“老款换壳特供版”，价格看似便宜但砍掉了关键热水洗或机械臂边刷",
            "首评全是“颜值高、解放双手”，真正决定留存的是 90-180 天后的漏水、报错、发臭与返修率",
        ],
        "evaluation_focus": ["90天+追评故障与发臭反馈", "宠物毛发实测防缠绕", "算法稳定度与建图丢图率", "国补+百亿补贴真实到手价"],
        "brands": [
            {
                "brand_name": "石头 Roborock",
                "tier": "tier1_engineering",
                "oem_risk_score": 12,
                "key_series": [
                    {"series_name": "P 系列（如 P20 Pro）", "positioning": "高性价比走量旗舰", "pros": "双锥形防缠绕刷口碑极稳，路径规划算法行业第一梯队", "cons": "机身高度略高于超薄 G 系列，部分低矮沙发需量尺寸", "recommended": True},
                    {"series_name": "G 系列旗舰", "positioning": "全能顶配/超薄线", "pros": "做工扎实，避障与基站集成度高", "cons": "首发定价较高，适合大促/国补入手", "recommended": True},
                ],
                "marketing_noise_notes": "存在新品期集中测评投放，但因为用户基数大，知乎与京东 90 天以上真实追评样本最容易交叉验证。",
                "aftersales_summary": "官方售后体系较规范，主机 2 年质保，配件透明度高。",
            },
            {
                "brand_name": "云鲸 Narwal",
                "tier": "tier2_value",
                "oem_risk_score": 24,
                "key_series": [
                    {"series_name": "逍遥 / J 系列", "positioning": "拖地安静与防缠绕强项", "pros": "气旋导流滚刷防缠毛表现优秀，运行噪音控制出色", "cons": "越障与复杂环境导航偶有弱于石头，高端线价格偏高", "recommended": True},
                ],
                "marketing_noise_notes": "小红书种草密度很高，选购时要滤掉颜值向短评，重点看 60 天后尘袋/水箱发臭与清扫效率反馈。",
                "aftersales_summary": "上门安装上下水服务较成熟，售后态度中等偏上。",
            },
            {
                "brand_name": "追觅 Dreame",
                "tier": "tier2_value",
                "oem_risk_score": 30,
                "key_series": [
                    {"series_name": "S / X 系列", "positioning": "硬件堆料激进派", "pros": "机械臂、仿生越障、割毛滚刷创新快，纸面配置拉满", "cons": "SKU 迭代极快易背刺老用户，部分批次水泵/基站品控波动明显", "recommended": True},
                ],
                "marketing_noise_notes": "全渠道达人直播与信息流广告极多，务必对比同配置老款与新款差价，警惕“渠道特供阉割款”。",
                "aftersales_summary": "官方保修 2 年，大促期维修排队偶有吐槽，优先选京东自营。",
            },
            {
                "brand_name": "某强营销贴牌机型（警惕类）",
                "tier": "oem_influencer",
                "oem_risk_score": 78,
                "key_series": [
                    {"series_name": "直播间专供“全能旗舰”", "positioning": "超高参数宣传+大额返现券", "pros": "直播间立减噱头大、首付门槛低", "cons": "建图丢图频繁、三个月后基站漏水/异响率高、APP 维护停滞", "recommended": False},
                ],
                "marketing_noise_notes": "30 天销量常靠直播间冲榜，评论区充斥“主播推荐闭眼入”“好评返现50元”模板。",
                "aftersales_summary": "寄修周期长，易出现耗材停产断供。",
            },
        ],
    },
    "coffee_machine": {
        "label": "意式半自动咖啡机",
        "keywords": ["咖啡机", "意式", "半自动", "浓缩", "萃取", "双锅炉", "拉花", "磨豆"],
        "default_budget": (1800.0, 4800.0),
        "must_have_specs": [
            "58mm 商用标准冲煮头与手柄（通用配件多、萃取均匀度远胜 51mm 玩具机）",
            "PID 精准控温 + 稳定 9bar 萃取压力（避免 15bar/20bar 虚标泵压噱头）",
            "独立蒸汽锅炉或双加热块（做拿铁无需漫长等待降温/排空）",
            "如果买研磨一体机，需确认刀盘同心度与残粉率（优先分体机 + 独立磨豆机更稳）",
        ],
        "dealbreakers": [
            "仅靠“20bar高压泵”作为核心卖点的廉价单加热块网红机（温度漂移大、蒸汽湿水无法绵密打奶）",
            "非标 51mm 塑料感手柄、无泄压三通阀（拔手柄喷粉渣）",
            "机身共振极大、出厂水泵漏水或售后配件天价的贴牌机",
        ],
        "marketing_traps": [
            "小红书/抖音大量“高颜值奶油风咖啡角”精修图软广，回避萃取温控飘移与蒸汽无力问题",
            "把水泵极限压力“20bar”吹成高端指标（真正意式萃取只需要稳定的 9bar！）",
            "赠送一堆廉价配件（压粉锤、拉花缸）抬高标价，掩盖核心加热系统缩水",
        ],
        "evaluation_focus": ["温控稳定性与连续出杯表现", "蒸汽干燥度与奶泡绵密感", "半年以上漏水/水泵故障率", "同型号多平台真实低价"],
        "brands": [
            {
                "brand_name": "格米莱 Gemilai",
                "tier": "tier1_engineering",
                "oem_risk_score": 18,
                "key_series": [
                    {"series_name": "CRM3145 / 猫头鹰系列", "positioning": "国产家用进阶硬核主力", "pros": "58mm 商用口径+PID+独立蒸汽加热，性价比和改装生态成熟", "cons": "外观偏工业直男风，部分批次出厂细节装配略粗糙", "recommended": True},
                    {"series_name": "CRM3007L / 3005 系列", "positioning": "千元级入门实用款", "pros": "58mm 门槛低，配件好买", "cons": "连续出杯温控不及双加热旗舰", "recommended": True},
                ],
                "marketing_noise_notes": "咖啡玩家社区讨论扎实，但近年网红款也有较多小红书达人推广，建议重点看咖啡老手长测追评。",
                "aftersales_summary": "国内自研制造，配件价格合理，维修响应快。",
            },
            {
                "brand_name": "铂富 Breville",
                "tier": "tier1_engineering",
                "oem_risk_score": 14,
                "key_series": [
                    {"series_name": "BES870 / 876 经典研磨一体", "positioning": "省心高质感家用标杆", "pros": "工业设计、机身质感、预热速度与操作友好度极佳", "cons": "54mm 冲煮头配件不如 58mm 通用，内置磨豆机磨浅烘豆吃力，国行溢价高", "recommended": True},
                ],
                "marketing_noise_notes": "颜值和品牌光环带来大量晒图好评，跨平台水货/海淘与国行差价极大，务必核对电压与保修。",
                "aftersales_summary": "国行售后规范但过保维修配件较贵。",
            },
            {
                "brand_name": "某奶油风网红贴牌机（警惕类）",
                "tier": "oem_influencer",
                "oem_risk_score": 85,
                "key_series": [
                    {"series_name": "高颜值复古 20bar 网红机", "positioning": "社媒颜值种草收割", "pros": "适合拍照摆拍", "cons": "无三通泄压、水温乱飘、蒸汽喷水、三个月密封圈漏水", "recommended": False},
                ],
                "marketing_noise_notes": "评论区几乎清一色“奶油风绝绝子”“直播间闭眼冲”，真正懂咖啡的追评极少且差评集中。",
                "aftersales_summary": "贴牌代工无长期配件保障。",
            },
        ],
    },
    "air_conditioner": {
        "label": "空调",
        "keywords": ["空调", "挂机", "柜机", "1.5匹", "大1.5匹", "新一级", "双排铜管", "外机"],
        "default_budget": (2200.0, 4500.0),
        "must_have_specs": [
            "外机核心用料：双排冷凝器铜管 + 电子膨胀阀（切忌被阉割成单排管+毛细管！）",
            "APF 新一级能效（≥5.27）与宽温域稳定运行（高温防停机/低温制热）",
            "压缩机品牌与排量（美芝、凌达、松下、海立主流大排量更稳）",
            "内机低频静音（≤18dB）与防直吹导风板设计",
        ],
        "dealbreakers": [
            "外机重量缩水严重（＜24kg 的 1.5 匹机常见减配单排铜管）",
            "安装乱收费（高空费、铜管加长、抽真空不规范导致后期不制冷）",
        ],
        "marketing_traps": [
            "线上特供型号只改一个字母就减配外机电子膨胀阀和双排铜管",
            "所谓“新风/语音/AI省电”溢价 800-1500 元，但核心换热硬件反而不如基础主力款",
        ],
        "evaluation_focus": ["外机核心拆机用料", "安装规范与售后网点", "夏季高温与冬季制热长测", "国补后跨平台真实价"],
        "brands": [
            {
                "brand_name": "美的 Midea / 华凌",
                "tier": "tier1_engineering",
                "oem_risk_score": 14,
                "key_series": [
                    {"series_name": "华凌神机 N8HE1 Pro / 美的酷省电", "positioning": "拆机用料透明高性价比线", "pros": "双排铜管+电子膨胀阀+美芝压缩机配置清晰，共享美的售后网点", "cons": "外观质感偏素，注意核对具体年份改款是否减配", "recommended": True},
                ],
                "marketing_noise_notes": "型号改款频繁（如 HE1 vs HE1 Pro），跨平台搜索务必核对完整能效标型号。",
                "aftersales_summary": "全国自建售后网点覆盖广，6 年包修。",
            },
            {
                "brand_name": "格力 Gree",
                "tier": "tier1_engineering",
                "oem_risk_score": 12,
                "key_series": [
                    {"series_name": "云佳 / 云锦系列", "positioning": "长质保耐用主力线", "pros": "10 年免费包修政策硬核，外机防腐蚀与稳定度口碑好", "cons": "同配置比美的/华凌贵 500-900 元，部分低价款改款存在减配争议", "recommended": True},
                ],
                "marketing_noise_notes": "线下和线上专供型号多，注意避免高溢价线下专供款。",
                "aftersales_summary": "整机 10 年免费包修，长期持有省心。",
            },
            {
                "brand_name": "某电商减配特供款（警惕类）",
                "tier": "oem_influencer",
                "oem_risk_score": 76,
                "key_series": [
                    {"series_name": "AI语音/低价网红新风款", "positioning": "重概念轻外机用料", "pros": "直播间补贴价显低、卖点词多", "cons": "单排铜管+毛细管减配、高温制冷衰减快、外机高频共振异响", "recommended": False},
                ],
                "marketing_noise_notes": "常以“AI智控省电50%”作为主标题投放，回避外机排数和重量参数。",
                "aftersales_summary": "安装外包乱收费投诉多。",
            },
        ],
        "draft_skus": [
            {
                "brand": "华凌",
                "series": "华凌神机系列",
                "model_code": "N8HE1 Pro",
                "title": "华凌 大1.5匹 新一级能效 变频冷暖挂机 KFR-35GW/N8HE1 Pro（双排铜管+电子膨胀阀）",
                "key_specs": {"外机配置": "双排冷凝器铜管 + 电子膨胀阀 + 美芝压缩机", "能效": "新一级 APF 5.30", "静音": "低频 18dB", "质保": "美的售后 6 年整机包修"},
                "reference_msrp": 2499.0,
                "repeat_buyer_rate": 0.28,
                "qa_recommend_rate": 0.90,
                "recent_30d_claimed_sales": 5400,
                "is_influencer_heavy": False,
                "summary_verdict": "2000元档拆机用料最透明的硬核主力：双排铜管+电子膨胀阀+美芝压缩机全齐，共享美的售后网点，长测夏季高温与卧室低频静音均很稳。",
                "pros": ["外机用料扎实不缩水，高温天气制冷不衰减", "卧室夜间低频静音实测 19dB 表现优秀", "国补+券后到手跌破 2000 元性价比极高"],
                "cons": ["机身外观偏素无花哨语音功能", "默认不带实体遥控器需确认赠品或手机控制"],
                "pitfalls": ["下单前确认型号为 N8HE1 Pro 而非减配单排管衍生尾号；安装时盯着师傅抽真空满 15 分钟"],
                "offers": [
                    ("jd", "华凌京东自营旗舰店", "self_operated", "https://item.jd.com/100055912831.html", "大1.5匹 双排铜管", 2499, 100, 380, 0, 72, 1959),
                    ("tmall", "华凌官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=712839102", "大1.5匹 双排铜管", 2599, 150, 380, 0, 72, 1999),
                    ("pdd", "美系大家电授权店", "authorized", "https://mobile.yangkeduo.com/goods.html?goods_id=8819273", "大1.5匹 双排铜管", 2399, 80, 360, 0, 72, 1949),
                ],
                "reviews": [
                    ("jd", "followup_review", "回头客 · 老用户", True, True, 180, 5.0, "家里次卧前年装过一台，今年主卧复购 N8HE1 Pro。用满半年经历整个夏天 40℃ 高温，制冷非常快，晚上开睡眠档实测 19dB 几乎听不到声音，一晚耗电约 2.1 度电。美的售后上门安装规范抽真空 15 分钟。唯一不足是外观确实普通。", True, _ago(5)),
                    ("jd", "qa_answer", "已购用户", False, True, 120, 5.0, "问大家实话：外机沉甸甸双排铜管，2000 块预算闭眼选这台，别多花 1000 买华而不实的语音款。", False, _ago(12)),
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "顺丰很快包装严实还没安装先好评！", False, _ago(3)),
                ],
            },
            {
                "brand": "格力 Gree",
                "series": "云佳主力系列",
                "model_code": "KFR-35GW/NhGc1B",
                "title": "格力 云佳 大1.5匹 新一级能效 变频冷暖挂机（10年免费包修）",
                "key_specs": {"外机配置": "凌达压缩机 + 电子膨胀阀", "能效": "新一级 APF 5.27", "质保": "整机 10 年免费包修"},
                "reference_msrp": 2999.0,
                "repeat_buyer_rate": 0.26,
                "qa_recommend_rate": 0.85,
                "recent_30d_claimed_sales": 4100,
                "is_influencer_heavy": False,
                "summary_verdict": "更看重 10 年官方免费包修与长周期省心维护的稳妥备选；价格比华凌贵约 500 元，综合性价比略逊但耐用口碑稳健。",
                "pros": ["10 年整机免费包修政策行业领先", "内外机壳体工艺扎实、异响反馈少"],
                "cons": ["同价位配置性价比弱于华凌 N8HE1 Pro", "不带上下左右全向扫风的高阶风道"],
                "pitfalls": ["注意区分新一级云佳与低价三级能效版本，勿买错后缀"],
                "offers": [
                    ("jd", "格力京东自营旗舰店", "self_operated", "https://item.jd.com/100019283741.html", "大1.5匹 新一级", 2999, 100, 420, 0, 120, 2429),
                    ("tmall", "格力官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=681927361", "大1.5匹 新一级", 3099, 150, 420, 0, 120, 2469),
                ],
                "reviews": [
                    ("jd", "followup_review", "格力老用户", True, True, 210, 4.5, "父母家一直用格力，新房复购云佳用了七个月。制冷稳定没有高频电流声，十年包修买着放心。缺点是比美的系贵了五百多，且安装支架与高空费需额外付。", True, _ago(9)),
                    ("jd", "qa_answer", "已购用户", False, True, 90, 4.5, "问大家实答：预算 2500 左右求 10 年稳妥选云佳没毛病，追求极致堆料省钱选华凌。", False, _ago(16)),
                ],
            },
            {
                "brand": "极风智控（低价减配特供款）",
                "series": "AI省电网红款",
                "model_code": "JF-35AI",
                "title": "极风智控 JF-35AI 大1.5匹 AI语音超省电 新一级变频挂机空调",
                "key_specs": {"外机配置": "单排冷凝管 + 毛细管节流（减配）", "卖点": "宣称 AI 省电 50%", "质保": "外包联保"},
                "reference_msrp": 2399.0,
                "repeat_buyer_rate": 0.04,
                "qa_recommend_rate": 0.28,
                "recent_30d_claimed_sales": 11200,
                "is_influencer_heavy": True,
                "summary_verdict": "典型直播间“概念溢价+外机减配”陷阱：外机减配单排铜管与毛细管，清洗掉 60% 刷评/直播间话术后，夏季 90 天追评高频反馈外机共振异响与制冷慢。",
                "pros": ["直播间大额券后标价显得便宜"],
                "cons": ["单排铜管高温天气制冷效率明显下滑", "外机压缩机低频共振传进卧室影响睡眠", "第三方外包安装乱收高空和铜管费"],
                "pitfalls": ["评论区充斥直播间导流与返现好评，切勿仅看月销破万下单"],
                "offers": [
                    ("tmall", "极风智控旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=991827111", "大1.5匹 AI语音版", 2899, 600, 100, 0, 12, 1699),
                    ("pdd", "极风百亿补贴专营店", "third_party", "https://mobile.yangkeduo.com/goods.html?goods_id=991827", "大1.5匹 AI语音版", 2299, 200, 0, 0, 12, 1699),
                ],
                "reviews": [
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！", True, _ago(8, 1)),
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "制冷很快外观大气，做工精细非常满意，性价比超高强烈推荐大家购买！", True, _ago(8, 2)),
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "制冷很快外观大气，做工精细非常满意，性价比超高强烈推荐大家入手！", True, _ago(8, 3)),
                    ("pdd", "initial_review", "匿名", False, True, 1, 5.0, "五星好评返现30元凑够十五字，物流很快包装好，还没装先好评！", False, _ago(9)),
                    ("tmall", "followup_review", "真实买家", False, True, 95, 1.5, "被直播间种草买的，三个月真实追评彻底踩雷：外机轻飘飘只有21公斤拆开是单排铜管，夏天38℃开了两小时房间降不下来，外机异响共振实测 58dB 吵得睡不着，安装师傅乱收费客服敷衍推诿！", True, _ago(5)),
                    ("tmall", "qa_answer", "已购用户", False, True, 60, 2.0, "问大家真心劝退：参数虚标省电全是噱头，不如买华凌格力。", False, _ago(11)),
                ],
            },
        ],
    },
    "washer_dryer": {
        "label": "洗烘套装/洗烘一体",
        "keywords": ["洗衣机", "烘干机", "洗烘", "热泵", "滚筒", "小天鹅", "海尔", "西门子"],
        "default_budget": (3500.0, 8500.0),
        "must_have_specs": [
            "烘干路线：预算与空间允许优先【独立热泵烘干套装】，明显优于普通冷凝洗烘一体",
            "洗净比 ≥ 1.08 + BLDC/DD 直驱变频电机 + 绒毛多层过滤（尤其养宠家庭）",
            "热泵烘干机需支持 1:1 正反转防缠绕 + 线屑易清理/冷凝器自清洁",
        ],
        "dealbreakers": [
            "无独立绒毛收集器的廉价冷凝洗烘一体机（半年后风道糊满毛絮、烘干发臭耗时3小时）",
            "脱水震动移位、门封圈易发霉且售后推诿",
        ],
        "marketing_traps": [
            "把“蒸汽除菌/蓝氧/超微净泡”等营销名词包装成高溢价，实际核心在于电机、洗净比和热泵正反转",
            "同系列电商专供版把金属内筒提升筋或双擎电机降配成单擎",
        ],
        "evaluation_focus": ["烘干均匀度与除毛表现", "脱水静音与防震", "使用一年后冷凝器/风道维护体验", "渠道以旧换新+国补底价"],
        "brands": [
            {
                "brand_name": "海尔 Haier",
                "tier": "tier1_engineering",
                "oem_risk_score": 14,
                "key_series": [
                    {"series_name": "云溪 / 精华洗 + 双擎热泵套装", "positioning": "双擎防缠绕热泵标杆", "pros": "独立电机+独立风机双擎热泵，1:1全时正反转不缠床单，四层线屑过滤除猫毛极强", "cons": "套系价格高于入门单擎款", "recommended": True},
                ],
                "marketing_noise_notes": "注意区分“单擎热泵”与真正的“双擎热泵”，两者价差与防缠绕效果差距大。",
                "aftersales_summary": "海尔自营售后网络口碑稳居行业头部。",
            },
            {
                "brand_name": "小天鹅 LittleSwan",
                "tier": "tier1_engineering",
                "oem_risk_score": 15,
                "key_series": [
                    {"series_name": "小乌梅 / 本色洗烘套装", "positioning": "国产主力超薄全嵌线", "pros": "水魔方冷水洗与热泵正反转体验成熟，超薄机身适配度高", "cons": "型号细分极多（2.0/高奢版/纯平版），比价易看花眼", "recommended": True},
                ],
                "marketing_noise_notes": "短视频与小红书家居装修博主推广极多，建议按精准型号对比线屑过滤结构与实付价。",
                "aftersales_summary": "美的系全国联保网点，安装与维修响应稳定。",
            },
            {
                "brand_name": "某低价网红冷凝洗烘一体（警惕类）",
                "tier": "oem_influencer",
                "oem_risk_score": 78,
                "key_series": [
                    {"series_name": "超薄颜值冷凝洗烘一体", "positioning": "营销颜值+低价入门", "pros": "价格门槛低且只占一台机位", "cons": "无绒毛过滤网半年堵风道发臭、烘干高温缩水严重", "recommended": False},
                ],
                "marketing_noise_notes": "小红书装修笔记常推“千元洗烘一体平替”，回避毛絮堵塞与烘干耗时 3 小时以上痛点。",
                "aftersales_summary": "上门拆洗风道收费高昂且不在免费保修内。",
            },
        ],
        "draft_skus": [
            {
                "brand": "海尔 Haier",
                "series": "云溪双擎热泵套装",
                "model_code": "EG100MATESL6+HGY100F",
                "title": "海尔 云溪 10kg 精华洗 + 双擎热泵烘干机 1:1全时正反转洗烘套装（四层除毛）",
                "key_specs": {"烘干技术": "双擎热泵 1:1 全时正反转", "除毛过滤": "四层线屑过滤网", "电机": "FPA 直驱变频电机", "洗净比": "1.10"},
                "reference_msrp": 7999.0,
                "repeat_buyer_rate": 0.27,
                "qa_recommend_rate": 0.91,
                "recent_30d_claimed_sales": 3800,
                "is_influencer_heavy": False,
                "summary_verdict": "养宠家庭与床单防缠绕首选：真正双擎独立风机+1:1全时正反转，四层过滤网除猫毛极彻底，海尔自营售后省心。",
                "pros": ["双擎全时正反转烘四件套绝不卷成麻花，烘得透且蓬松", "四层滤网每次烘完能吸出整层猫毛，极省心", "FPA 直驱脱水安静稳固不移位"],
                "cons": ["套系总价略高于小天鹅入门套装", "需预留叠放或并排的阳台空间"],
                "pitfalls": ["购买时核对烘干机确认为双擎型号，勿被导购替换成单擎减配套装"],
                "offers": [
                    ("jd", "海尔京东自营旗舰店", "self_operated", "https://item.jd.com/100089123456.html", "云溪双擎洗烘套装", 7999, 300, 1200, 0, 36, 6399),
                    ("tmall", "海尔官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=781927361", "云溪双擎洗烘套装", 8199, 400, 1200, 0, 36, 6499),
                ],
                "reviews": [
                    ("jd", "followup_review", "养宠老用户复购", True, True, 180, 5.0, "用了半年追评：家里两只猫，每次烘完打开四层滤网直接撕下一层厚猫毛，衣服彻底告别粘毛。双擎正反转烘 2 米被套从来没裹成一团，直驱脱水实测 52dB 很稳。唯一不足是叠放后顶部操作面板偏高。", True, _ago(4)),
                    ("jd", "qa_answer", "已购用户", False, True, 100, 5.0, "问大家实话：只要阳台放得下，独立双擎热泵套装比任何洗烘一体机强十倍，国补后六千多非常值。", False, _ago(14)),
                ],
            },
            {
                "brand": "小天鹅 LittleSwan",
                "series": "小乌梅 2.0 套装",
                "model_code": "TG100RVIC+TH100VH87",
                "title": "小天鹅 小乌梅 2.0 超薄全嵌 10kg 蓝氧护色 + 热泵洗烘套装",
                "key_specs": {"机身": "超薄全嵌", "洗净比": "1.10 水魔方冷水洗", "烘干": "变频热泵正反转", "保修": "3年官方联保"},
                "reference_msrp": 7299.0,
                "repeat_buyer_rate": 0.23,
                "qa_recommend_rate": 0.84,
                "recent_30d_claimed_sales": 4600,
                "is_influencer_heavy": True,
                "summary_verdict": "超薄嵌入颜值与冷水护色体验出色，适合严格要求 600mm 柜体平嵌的家庭；除毛与大件正反转略逊海尔双擎。",
                "pros": ["超薄机身嵌入定制阳台柜严丝合缝", "冷水洗护色防串色表现稳健"],
                "cons": ["小红书装修投放多，需滤掉颜值好评", "烘厚四件套偶有轻微打结需抖开"],
                "pitfalls": ["同系列子型号极多，下单务必比对完整型号码与国补实付价"],
                "offers": [
                    ("jd", "小天鹅京东自营旗舰店", "self_operated", "https://item.jd.com/100091827364.html", "小乌梅2.0套装", 7299, 250, 1100, 0, 36, 5849),
                    ("tmall", "小天鹅官方旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=791827361", "小乌梅2.0套装", 7399, 300, 1100, 0, 36, 5899),
                ],
                "reviews": [
                    ("jd", "followup_review", "真实买家", False, True, 120, 4.5, "用了四个月追评：嵌进 60cm 柜子严丝合缝确实好看，冷水洗白T恤不发黄。不过烘大床单偶尔会裹在一起，需要中途抖一下。", True, _ago(8)),
                    ("xiaohongshu", "community_post", "装修博主", False, False, 0, 5.0, "#家居好物 小乌梅阳台颜值天花板！六边形战士没有短板，戳下方链接活动价只要5999家人们闭眼冲！", True, _ago(5)),
                ],
            },
            {
                "brand": "优净生活（网红冷凝一体机）",
                "series": "奶油风超薄洗烘一体",
                "model_code": "YJ-10C",
                "title": "优净生活 YJ-10C 10kg 奶油风超薄冷凝洗烘一体机 蒸汽除菌除螨",
                "key_specs": {"烘干技术": "普通冷凝烘干（无独立绒毛滤网）", "宣称卖点": "纳米蒸汽除菌", "保修": "1年店保"},
                "reference_msrp": 3699.0,
                "repeat_buyer_rate": 0.03,
                "qa_recommend_rate": 0.24,
                "recent_30d_claimed_sales": 9800,
                "is_influencer_heavy": True,
                "summary_verdict": "典型“颜值一体机”避雷款：无独立绒毛过滤网的冷凝结构，养宠家庭半年风道必糊毛发臭，烘干 3 小时仍潮湿且衣服缩水。",
                "pros": ["占地小、奶油白外观适合租房过渡"],
                "cons": ["无绒毛滤网，猫毛全堵在风道里三个月后烘干发臭", "冷凝高温烘干导致纯棉衣服缩水发硬", "售后拆洗风道收费 260 元/次"],
                "pitfalls": ["评论区充斥直播间导流与返现好评，切忌把冷凝一体机当独立热泵买"],
                "offers": [
                    ("tmall", "优净生活旗舰店", "flagship", "https://detail.tmall.com/item.htm?id=98271655", "奶油白洗烘一体", 4299, 700, 0, 0, 12, 2699),
                ],
                "reviews": [
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "在主播直播间抢的，颜值绝绝子，家人们闭眼冲不踩雷！", True, _ago(7, 1)),
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "颜值超高做工精细，摆在阳台高端大气上档次，性价比超高强烈推荐大家购买！", True, _ago(7, 2)),
                    ("tmall", "initial_review", "匿名", False, True, 1, 5.0, "颜值超高做工精细，摆在阳台高端大气上档次，性价比超高强烈推荐大家入手！", True, _ago(7, 3)),
                    ("tmall", "followup_review", "养猫踩坑用户", False, True, 110, 1.5, "用了三个半月血泪追评：千万别买无绒毛过滤网的冷凝一体机！猫毛全粘在风道里现在一烘干就发臭，烘三小时还是潮的，客服推诿说清理风道自费 260 拒保！", True, _ago(4)),
                ],
            },
        ],
    },
}


def detect_category(user_query: str, category_hint: str | None = None) -> str:
    if category_hint and category_hint in CATEGORY_CATALOG:
        return category_hint
    q = user_query.lower()
    best_cat = "general_3c"
    best_hits = 0
    for cat_key, meta in CATEGORY_CATALOG.items():
        hits = sum(1 for kw in meta["keywords"] if kw in q)
        if hits > best_hits:
            best_hits = hits
            best_cat = cat_key
    return best_cat


def parse_budget_from_query(user_query: str) -> tuple[float | None, float | None]:
    q = user_query.replace("，", ",").replace("～", "-").replace("~", "-").replace("到", "-")
    m_range = re.search(r"(\d+(?:\.\d+)?)\s*(k|K|千)?\s*[-—]\s*(\d+(?:\.\d+)?)\s*(k|K|千)?", q)
    if m_range:
        v1 = float(m_range.group(1)) * (1000 if m_range.group(2) else 1)
        v2 = float(m_range.group(3)) * (1000 if m_range.group(4) else 1)
        if not (v1 < 50 and v2 < 50):
            return min(v1, v2), max(v1, v2)

    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(k|K|千|元|块)?", q):
        num = float(m.group(1))
        unit = m.group(2) or ""
        val = num * 1000 if unit in ("k", "K", "千") else num
        if val < 300 or val in (1080, 1440, 2160, 2024, 2025, 2026):
            continue
        span_after = q[m.end() : m.end() + 4]
        if any(w in span_after for w in ["以内", "以下"]):
            return round(val * 0.65, 0), val
        return round(val * 0.8, 0), round(val * 1.15, 0)
    return None, None


def extract_usage_scenarios(user_query: str) -> list[str]:
    candidates = [
        ("办公", "日常重度办公/文字处理"),
        ("修图", "摄影后期/色彩敏感设计修图"),
        ("设计", "专业平面/UI 视觉设计"),
        ("护眼", "长时间盯屏低疲劳护眼"),
        ("游戏", "兼顾高刷新率影音游戏"),
        ("宠物", "养宠家庭毛发防缠绕与除味"),
        ("猫", "养猫家庭防缠毛与低噪避障"),
        ("狗", "养狗家庭强清洁与防误触"),
        ("老人", "操作简便与稳定低故障"),
        ("拿铁", "日常奶咖/拿铁高频蒸汽打奶"),
        ("美式", "快捷稳定意式浓缩/美式"),
        ("卧室", "卧室低频静音睡眠场景"),
        ("售后", "高优先度看重官方长质保与省心售后"),
        ("不要网红", "明确排斥纯贴牌网红溢价与水军爆款"),
    ]
    found = [desc for kw, desc in candidates if kw in user_query]
    return found or ["高客单价理性选购，优先真实长周期口碑与稳定售后"]


def _get_builtin_draft_skus(cat_key: str) -> list[dict[str, Any]]:
    meta = CATEGORY_CATALOG.get(cat_key)
    if meta and meta.get("draft_skus"):
        return meta["draft_skus"]
    # Reuse rich benchmark SKUs for monitor / robot_vacuum / coffee_machine so newly created queries in these categories also get instant candidate drafts!
    if cat_key in ("monitor", "robot_vacuum", "coffee_machine"):
        from app.seed.demo_data import _seed_session_payloads

        for sess in _seed_session_payloads():
            if sess["category"] == cat_key:
                return sess["skus"]
    return []


async def plan_shopping_session(
    user_query: str,
    budget_min: float | None = None,
    budget_max: float | None = None,
    category_hint: str | None = None,
    use_llm: bool = True,
    db: Session | None = None,
) -> dict[str, Any]:
    """
    Decomposes a natural-language buying request into structured specs, anti-hype traps,
    brand/series landscape, AND initial candidate SKUs (auto-drafted via LLM or 3C knowledge base)
    so users immediately get an actionable 首选/备选/避雷 report and can refine with real captures.
    """
    cat_key = detect_category(user_query, category_hint)
    parsed_min, parsed_max = parse_budget_from_query(user_query)
    b_min = budget_min if budget_min is not None else parsed_min
    b_max = budget_max if budget_max is not None else parsed_max

    cat_meta = CATEGORY_CATALOG.get(cat_key)
    if cat_meta:
        if b_min is None and b_max is None:
            b_min, b_max = cat_meta["default_budget"]
        result: dict[str, Any] = {
            "title": user_query[:42].strip() if len(user_query) <= 42 else f"{cat_meta['label']}选品：{user_query[:26]}...",
            "category": cat_key,
            "category_label": cat_meta["label"],
            "budget_min": b_min,
            "budget_max": b_max,
            "parsed_requirements": {
                "usage_scenarios": extract_usage_scenarios(user_query),
                "must_have_specs": cat_meta["must_have_specs"],
                "dealbreakers": cat_meta["dealbreakers"],
                "marketing_traps": cat_meta["marketing_traps"],
                "evaluation_focus": cat_meta["evaluation_focus"],
                "llm_powered": False,
            },
            "brands": cat_meta["brands"],
            "draft_skus": _get_builtin_draft_skus(cat_key),
        }
    else:
        result = {
            "title": user_query[:40].strip(),
            "category": "general_3c",
            "category_label": "高客单价理性选品",
            "budget_min": b_min,
            "budget_max": b_max,
            "parsed_requirements": {
                "usage_scenarios": extract_usage_scenarios(user_query),
                "must_have_specs": [
                    "核心元器件与代工来源透明，拒绝参数堆砌但无长期验证的纯贴牌款",
                    "至少 1-3 年官方联保与可核验售后网点",
                    "跨平台同型号完整 SKU 规格一致（防止特供减配版）",
                ],
                "dealbreakers": [
                    "首评 99% 但 90 天追评集中爆发故障或售后推诿的网红爆款",
                    "靠先涨价再发大额券制造假折扣的渠道链接",
                ],
                "marketing_traps": [
                    "社交媒体/直播间大V单边种草话术，回避长期耐用性与噪音/功耗短板",
                    "用可刷的近 30 天销量替代真实复购率与长周期满意度",
                ],
                "evaluation_focus": ["长周期追评满意度", "口碑含真率", "回头客与问大家实答", "跨平台真实到手价"],
                "llm_powered": False,
            },
            "brands": [
                {
                    "brand_name": "行业一线研发主力阵营",
                    "tier": "tier1_engineering",
                    "oem_risk_score": 15,
                    "key_series": [
                        {"series_name": "常规主力旗舰/次旗舰系列", "positioning": "经过至少1代迭代的成熟型号", "pros": "品控与售后体系可查证，配件供应稳定", "cons": "首发期存在溢价，建议结合历史低价跨平台比价", "recommended": True}
                    ],
                    "marketing_noise_notes": "点击右上角「+ 补充商品/评价」或使用 Chrome 扩展采集候选型号的淘/京/拼页面与追评，自动去噪并生成跨平台比价。",
                    "aftersales_summary": "优先核验京东自营或品牌官旗联保条款。",
                },
                {
                    "brand_name": "强投流贴牌网红阵营（警惕类）",
                    "tier": "oem_influencer",
                    "oem_risk_score": 80,
                    "key_series": [
                        {"series_name": "直播间/信息流专供爆款", "positioning": "重买量轻研发", "pros": "营销话术和开箱颜值抓人", "cons": "90天追评翻车率高、售后履约弱", "recommended": False}
                    ],
                    "marketing_noise_notes": "重点筛查“返现好评”“直播间闭眼入”等模板评论占比。",
                    "aftersales_summary": "寄修门槛高，过保无备件风险大。",
                },
            ],
            "draft_skus": [],
        }

    # Optional LLM enrichment (supports ANY product category with real candidate drafts!)
    if use_llm:
        system_prompt = (
            "你是一名冷静、硬核、极度厌恶营销软广的中国高客单价理性选品专家。"
            "请只返回严格 JSON，包含字段："
            '{"title": str, "category_label": str, "usage_scenarios": [str], "must_have_specs": [str], '
            '"dealbreakers": [str], "marketing_traps": [str], "evaluation_focus": [str], '
            '"brands": [{"brand_name": str, "tier": "tier1_engineering|tier2_value|oem_influencer|caution", '
            '"oem_risk_score": int, "marketing_noise_notes": str, "aftersales_summary": str, '
            '"key_series": [{"series_name": str, "positioning": str, "pros": str, "cons": str, "recommended": bool}]}], '
            '"candidate_skus": [{"brand": str, "series": str, "model_code": str, "title": str, '
            '"reference_msrp": number, "estimated_jd_price": number, "estimated_tmall_price": number, "estimated_pdd_price": number, '
            '"warranty_months": int, "is_influencer_heavy": bool, "key_specs": {str: str}, '
            '"summary_verdict": str, "pros": [str], "cons": [str], "pitfalls": [str]}]}'
        )
        user_prompt = (
            f"用户购物需求：{user_query}\n"
            f"预算范围：{b_min or '未指定'} - {b_max or '未指定'} 元。\n"
            "请帮用户：1) 拆解真实选品硬指标与常见中国社媒/直播间营销坑；"
            "2) 梳理 3 个代表性品牌阵营；"
            "3) 起草 3 个真实市场上最典型的候选具体型号（2个实力派主力/备选 + 1个常见高营销溢价/易踩雷款），"
            "供用户后续用 Chrome 扩展或手工补充真实报价与追评校准。"
        )
        llm_data = await chat_json(system_prompt, user_prompt, db=db)
        if llm_data:
            if isinstance(llm_data.get("title"), str) and llm_data["title"].strip():
                result["title"] = llm_data["title"].strip()[:80]
            if isinstance(llm_data.get("category_label"), str) and llm_data["category_label"].strip():
                result["category_label"] = llm_data["category_label"].strip()[:40]
            for field in ("usage_scenarios", "must_have_specs", "dealbreakers", "marketing_traps", "evaluation_focus"):
                val = llm_data.get(field)
                if isinstance(val, list) and val:
                    result["parsed_requirements"][field] = [str(x) for x in val[:6]]
            if isinstance(llm_data.get("brands"), list) and len(llm_data["brands"]) >= 2:
                sanitized = []
                for b in llm_data["brands"][:6]:
                    if not isinstance(b, dict) or not b.get("brand_name"):
                        continue
                    series_list = []
                    for s in b.get("key_series", [])[:4]:
                        if isinstance(s, dict) and s.get("series_name"):
                            series_list.append({
                                "series_name": str(s.get("series_name", "")),
                                "positioning": str(s.get("positioning", "")),
                                "pros": str(s.get("pros", "")),
                                "cons": str(s.get("cons", "")),
                                "recommended": bool(s.get("recommended", True)),
                            })
                    tier = str(b.get("tier", "tier2_value"))
                    if tier not in ("tier1_engineering", "tier2_value", "oem_influencer", "caution"):
                        tier = "tier2_value"
                    sanitized.append({
                        "brand_name": str(b["brand_name"]),
                        "tier": tier,
                        "oem_risk_score": max(0, min(100, int(b.get("oem_risk_score", 25)))),
                        "key_series": series_list,
                        "marketing_noise_notes": str(b.get("marketing_noise_notes", "")),
                        "aftersales_summary": str(b.get("aftersales_summary", "")),
                    })
                if sanitized:
                    result["brands"] = sanitized

            if isinstance(llm_data.get("candidate_skus"), list) and llm_data["candidate_skus"]:
                drafted: list[dict[str, Any]] = []
                for c in llm_data["candidate_skus"][:4]:
                    if not isinstance(c, dict) or not c.get("title"):
                        continue
                    msrp = float(c.get("reference_msrp") or c.get("estimated_jd_price") or 0)
                    jd_p = float(c.get("estimated_jd_price") or msrp)
                    tm_p = float(c.get("estimated_tmall_price") or msrp)
                    pdd_p = float(c.get("estimated_pdd_price") or round(msrp * 0.94, 0))
                    w_m = int(c.get("warranty_months") or 24)
                    is_inf = bool(c.get("is_influencer_heavy", False))
                    offers = []
                    if jd_p > 0:
                        offers.append(("jd", "京东自营（AI初筛参考价，待校准）", "self_operated", "", "", jd_p, 0, 0, 0, w_m, round(jd_p * 0.92, 0)))
                    if tm_p > 0:
                        offers.append(("tmall", "天猫官旗（AI初筛参考价，待校准）", "flagship", "", "", tm_p, 0, 0, 0, w_m, round(tm_p * 0.92, 0)))
                    if pdd_p > 0:
                        offers.append(("pdd", "拼多多补贴参考（待核验保修）", "third_party", "", "", pdd_p, 0, 0, 0, 12, round(pdd_p * 0.94, 0)))
                    drafted.append({
                        "brand": str(c.get("brand", "")),
                        "series": str(c.get("series", "")),
                        "model_code": str(c.get("model_code", "")),
                        "title": str(c.get("title", "")),
                        "key_specs": {str(k): str(v) for k, v in (c.get("key_specs") or {}).items()},
                        "reference_msrp": msrp,
                        "repeat_buyer_rate": 0.05 if is_inf else 0.22,
                        "qa_recommend_rate": 0.35 if is_inf else 0.82,
                        "recent_30d_claimed_sales": 8000 if is_inf else 1800,
                        "is_influencer_heavy": is_inf,
                        "summary_verdict": f"[AI 初筛草稿] {c.get('summary_verdict', '')}",
                        "pros": [str(x) for x in (c.get("pros") or [])[:4]],
                        "cons": [str(x) for x in (c.get("cons") or [])[:4]],
                        "pitfalls": [str(x) for x in (c.get("pitfalls") or [])[:4]],
                        "offers": offers,
                        "reviews": [],
                    })
                if drafted:
                    result["draft_skus"] = drafted
            result["parsed_requirements"]["llm_powered"] = True

    return result
