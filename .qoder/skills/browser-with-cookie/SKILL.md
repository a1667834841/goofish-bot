---
name: browser-with-cookie
description: 启动Playwright浏览器并自动加载Cookie，实现免登录访问网站。适用于需要保持登录状态访问闲鱼等网站的场景。
---

# Browser With Cookie

使用Playwright启动浏览器并通过 `context.addCookies()` 在导航前注入Cookie，实现免登录访问网站。

## 使用场景

- 逆向分析网站API
- 保持登录状态抓取数据
- 自动化测试需要登录的页面
- 绕过登录弹窗直接访问需要认证的页面

## 使用方法

### 核心方法：使用 context.addCookies() 注入Cookie（推荐）

**重要**：必须在导航**之前**通过 `context.addCookies()` 设置Cookie，而不是通过 `document.cookie`。

用户提供Cookie字符串后，使用 `mcp_playwright_browser_run_code` 工具执行以下操作：

```javascript
// 使用 mcp_playwright_browser_run_code 工具
await mcp_playwright_browser_run_code({
  code: `async (page) => {
    const context = page.context();
    
    // 解析用户提供的Cookie字符串并转换为Cookie对象数组
    const cookies = [
      { name: 't', value: 'xxx', domain: '.goofish.com', path: '/' },
      { name: 'cookie2', value: 'xxx', domain: '.goofish.com', path: '/' },
      { name: '_m_h5_tk', value: 'xxx', domain: '.goofish.com', path: '/' },
      { name: '_m_h5_tk_enc', value: 'xxx', domain: '.goofish.com', path: '/' },
      { name: 'sgcookie', value: 'xxx', domain: '.goofish.com', path: '/' },
      { name: 'unb', value: 'xxx', domain: '.goofish.com', path: '/' },
      // ... 其他必要的Cookie
    ];
    
    // 在导航前注入Cookie到浏览器上下文
    await context.addCookies(cookies);
    
    // 导航到目标页面
    await page.goto('https://www.goofish.com/im');
    
    return 'Cookie设置成功';
  }`
});
```

### Cookie字符串解析示例

用户通常提供的是分号分隔的Cookie字符串，需要解析为对象数组：

```javascript
// 解析 "name1=value1; name2=value2" 格式的Cookie字符串
function parseCookieString(cookieStr, domain) {
  return cookieStr.split(';').map(pair => {
    const [name, ...valueParts] = pair.trim().split('=');
    return {
      name: name.trim(),
      value: valueParts.join('='), // 处理value中包含=的情况
      domain: domain,
      path: '/'
    };
  }).filter(c => c.name && c.value);
}
```

### 为什么不用 document.cookie？

`document.cookie` 方式有以下限制：
1. 只能设置当前域名的Cookie，无法设置 `httpOnly` 属性的Cookie
2. 需要先导航到目标页面才能设置Cookie，这会触发登录弹窗
3. 某些关键Cookie可能无法通过JavaScript设置

使用 `context.addCookies()` 可以：
1. 在导航前设置Cookie，避免触发登录检测
2. 设置任意属性的Cookie，包括 `httpOnly`
3. 确保Cookie在第一个请求时就已经存在

## 关键API端点

根据闲鱼网站分析，重要的API包括：

### 聊天相关

- `mtop.taobao.idlemessage.pc.session.sync` - 获取会话列表
- `mtop.idle.trade.pc.message.headinfo` - 获取聊天头部信息

### 消息相关

- `mtop.taobao.idlemessage.pc.loginuser.get` - 获取登录用户信息
- `mtop.taobao.idlemessage.pc.user.query` - 查询用户信息

## 工作流程

1. 解析用户提供的Cookie字符串
2. 使用 `mcp_playwright_browser_run_code` 注入Cookie并导航到目标URL
3. 使用 `mcp_playwright_browser_snapshot` 获取页面快照验证登录状态
4. 使用 `mcp_playwright_browser_network_requests` 获取网络请求
5. 使用 `mcp_playwright_browser_take_screenshot` 截图（如需要）

## 常用工具

| 工具 | 用途 |
|------|------|
| mcp_playwright_browser_run_code | 注入Cookie并导航（核心工具） |
| mcp_playwright_browser_snapshot | 获取页面快照 |
| mcp_playwright_browser_network_requests | 获取网络请求 |
| mcp_playwright_browser_take_screenshot | 截图 |
| mcp_playwright_browser_click | 点击元素 |
| mcp_playwright_browser_type | 输入文本 |

## 注意事项

- Cookie通常有时效性，过期后需要重新获取
- 某些网站会检测自动化浏览器，可能需要设置额外的浏览器参数
- 闲鱼网站需要的主要Cookie包括：t, cookie2, _m_h5_tk, _m_h5_tk_enc, sgcookie, unb, havana_lgc2_77等
- **必须使用 `context.addCookies()` 在导航前注入Cookie，否则会触发登录弹窗**
