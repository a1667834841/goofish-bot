// WebSocket 配置
export const WS_CONFIG = {
    URL: 'wss://wss-goofish.dingtalk.com/',
    HEARTBEAT_INTERVAL: 15,      // 心跳间隔（秒）
    HEARTBEAT_TIMEOUT: 30,       // 心跳超时（秒）
    TOKEN_REFRESH_INTERVAL: 60,  // Token刷新间隔（秒）- 1小时
    TOKEN_RETRY_INTERVAL: 300,     // Token刷新失败重试间隔（秒）- 5分钟
    MAX_RECONNECT_ATTEMPTS: 5,   // 最大重连次数
    RECONNECT_DELAY: 5000,       // 重连延迟（毫秒）
    APP_KEY: '444e9908a51d1cb236a27862abc769c9',
    SIGN_APP_KEY: '34839810'
}

// API 配置
export const API_CONFIG = {
    BASE_URL: 'https://h5api.m.goofish.com/h5',
    VERSION: '1.0'
}

// WebSocket RPC 路径
export const WS_RPC_PATHS = {
    LIST_USER_MESSAGES: '/r/MessageManager/listUserMessages',
    LIST_NEWEST_PAGINATION: '/r/Conversation/listNewestPagination',
    GET_BY_CIDS: '/r/Conversation/getByCids',
    LIST_TOP: '/r/Conversation/listTop',
    GET_SYNC_STATE: '/r/SyncStatus/getState',
    ACK_DIFF: '/r/SyncStatus/ackDiff',
    SEND_MESSAGE: '/r/MessageSend/sendByReceiverScope',
}

// RPC 默认配置
export const RPC_CONFIG = {
    TIMEOUT: 15000,               // RPC 请求超时（毫秒）
    MAX_SAFE_INTEGER: 9007199254740991,  // 首次分页锚点
    DEFAULT_PAGE_SIZE: 20,        // 默认每页消息数
    SESSION_PAGE_SIZE: 50,        // 默认每页会话数
    FETCH_INTERVAL: 3000,         // 分页请求间隔（毫秒）
}

// API 方法
export const API_METHODS = {
    TOKEN: 'mtop.taobao.idlemessage.pc.login.token',
    USER_INFO: 'mtop.idle.web.user.page.nav',
    LOGIN_USER: 'mtop.taobao.idlemessage.pc.loginuser.get',
    ITEM_LIST: 'mtop.idle.web.xyh.item.list',
    USER_HEAD: 'mtop.idle.web.user.page.head',
    SESSION_USER_QUERY: 'mtop.taobao.idlemessage.pc.user.query',
    HAS_LOGIN: 'newlogin/hasLogin.do',
    ORDER_DETAIL: 'mtop.idle.web.trade.order.detail',
    CONFIRM_SHIPMENT: 'mtop.taobao.idle.logistic.consign.dummy',
    FREE_SHIPPING: 'mtop.idle.groupon.activity.seller.freeshipping',
    SEARCH: 'mtop.taobao.idlemtopsearch.pc.search',
    ITEM_DETAIL: 'mtop.taobao.idle.pc.detail'
}

// Passport API 配置
export const PASSPORT_CONFIG = {
    BASE_URL: 'https://passport.goofish.com'
}

// 构建完整 API URL
export function buildApiUrl(method: string, version = API_CONFIG.VERSION): string {
    return `${API_CONFIG.BASE_URL}/${method}/${version}/`
}

// API 端点（兼容旧代码）
export const API_ENDPOINTS = {
    TOKEN: buildApiUrl(API_METHODS.TOKEN),
    USER_INFO: buildApiUrl(API_METHODS.USER_INFO),
    LOGIN_USER: buildApiUrl(API_METHODS.LOGIN_USER),
    ITEM_LIST: buildApiUrl(API_METHODS.ITEM_LIST),
    USER_HEAD: buildApiUrl(API_METHODS.USER_HEAD),
    SESSION_USER_QUERY: buildApiUrl(API_METHODS.SESSION_USER_QUERY, '4.0'),
    ORDER_DETAIL: buildApiUrl(API_METHODS.ORDER_DETAIL),
    CONFIRM_SHIPMENT: buildApiUrl(API_METHODS.CONFIRM_SHIPMENT),
    FREE_SHIPPING: buildApiUrl(API_METHODS.FREE_SHIPPING),
    SEARCH: buildApiUrl(API_METHODS.SEARCH),
    ITEM_DETAIL: buildApiUrl(API_METHODS.ITEM_DETAIL)
}

// WebSocket 请求头
export const WS_HEADERS = {
    'Accept-Encoding': 'gzip, deflate, br, zstd',
    'Accept-Language': 'zh-CN,zh;q=0.9',
    'Cache-Control': 'no-cache',
    'Connection': 'Upgrade',
    'Host': 'wss-goofish.dingtalk.com',
    'Origin': 'https://www.goofish.com',
    'Pragma': 'no-cache',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
}

// 日志配置
export const LOG_CONFIG = {
    LEVEL: 'INFO' as const,
    RETENTION_DAYS: 7
}

// 环境配置
export const ENV = {
    IS_DEV: process.env.NODE_ENV !== 'production'
}

// API 服务器配置
export const SERVER_CONFIG = {
    PORT: 3000,
    STATIC_DIR: 'public'
}

// 数据库配置
export const DB_CONFIG = {
    PATH: 'data/goofishcbot.db'
}
