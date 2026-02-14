/**
 * WebSocket RPC 请求/响应管理器
 * 
 * 通过 WebSocket 发送 RPC 请求并等待对应的响应（基于 mid 匹配）
 */

import WebSocket from 'ws'
import { createLogger } from '../core/logger.js'
import { RPC_CONFIG } from '../core/constants.js'
import { generateMid } from '../utils/crypto.js'

const logger = createLogger('Ws:RPC')

interface PendingRequest {
    resolve: (value: any) => void
    reject: (reason: any) => void
    timer: NodeJS.Timeout
    lwp: string
}

// 存储待处理的 RPC 请求 (mid -> PendingRequest)
const pendingRequests = new Map<string, PendingRequest>()

/**
 * 发送 WebSocket RPC 请求并等待响应
 */
export function sendRpcRequest(
    ws: WebSocket,
    lwp: string,
    body: any[],
    timeout = RPC_CONFIG.TIMEOUT
): Promise<any> {
    return new Promise((resolve, reject) => {
        if (!ws || ws.readyState !== WebSocket.OPEN) {
            reject(new Error('WebSocket 未连接'))
            return
        }

        const mid = generateMid()

        const timer = setTimeout(() => {
            pendingRequests.delete(mid)
            reject(new Error(`RPC 请求超时: ${lwp} (mid: ${mid})`))
        }, timeout)

        pendingRequests.set(mid, { resolve, reject, timer, lwp })

        const msg = {
            lwp,
            headers: { mid },
            body
        }

        const msgStr = JSON.stringify(msg)
        ws.send(msgStr)
        logger.info(`RPC 请求已发送: ${lwp} (mid: ${mid}), body: ${JSON.stringify(body)}`)
    })
}

/**
 * 处理 RPC 响应消息
 * 返回 true 表示已处理（是 RPC 响应），false 表示不是
 */
export function handleRpcResponse(msgData: any): boolean {
    // 记录所有可能的 RPC 响应格式
    if (msgData.code === undefined && !msgData.headers?.mid) {
        // 可能不是 RPC 响应
        return false
    }
    
    logger.debug(`收到可能的 RPC 响应: code=${msgData.code}, mid=${msgData.headers?.mid}, lwp=${msgData.lwp}`)

    if (!msgData.headers?.mid) {
        logger.debug(`消息没有 mid，跳过 RPC 处理`)
        return false
    }

    const mid = msgData.headers.mid
    const pending = pendingRequests.get(mid)

    if (!pending) {
        logger.debug(`找不到对应的待处理请求 (mid: ${mid})，当前待处理数量: ${pendingRequests.size}`)
        return false
    }

    clearTimeout(pending.timer)
    pendingRequests.delete(mid)

    if (msgData.code === 200) {
        logger.debug(`RPC 响应成功: ${pending.lwp} (mid: ${mid})`)
        pending.resolve(msgData.body)
    } else {
        logger.warn(`RPC 响应错误: ${pending.lwp} code=${msgData.code} (mid: ${mid}), 完整响应: ${JSON.stringify(msgData).substring(0, 500)}`)
        pending.reject(new Error(`RPC 错误 code=${msgData.code}: ${JSON.stringify(msgData.body || msgData)}`))
    }

    return true
}

/**
 * 清除所有待处理的请求（断线时调用）
 */
export function clearPendingRequests() {
    for (const [mid, pending] of pendingRequests) {
        clearTimeout(pending.timer)
        pending.reject(new Error('WebSocket 连接已断开'))
    }
    pendingRequests.clear()
    logger.debug('已清除所有待处理的 RPC 请求')
}

/**
 * 获取待处理请求数量
 */
export function getPendingCount(): number {
    return pendingRequests.size
}
