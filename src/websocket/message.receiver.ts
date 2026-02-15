import { createLogger } from '../core/logger.js'
import { decryptSyncData, extractChatMessage, isOrderStatusMessage } from './message.parser.js'
import { checkAutoReply, handleUserReply, getGoodsTitleById, fetchGoodsDetail } from '../services/index.js'
import { addRawMessage } from '../api/routes/dev-messages.route.js'
import { handleRpcResponse } from './ws-rpc.js'
import { getDeliveryContentByItemId } from '../db/index.js'
import type { ChatMessage, MessageCallback } from '../types/index.js'
import type { GoofishClient } from './client.js'

const logger = createLogger('Ws:Receiver')

export interface MessageReceiverContext {
    accountId: string
    myId: string
    client?: GoofishClient
    onMessage?: MessageCallback
    onAutoReply?: (chatId: string, senderId: string, content: string) => Promise<boolean | void>
}

/**
 * 处理同步消息数据
 */
export async function handleSyncMessage(msgData: any, ctx: MessageReceiverContext): Promise<ChatMessage[]> {
    const { accountId, myId, onMessage, onAutoReply } = ctx
    const body = msgData.body || {}
    let dataList: any[] = []

    if (body.syncPushPackage?.data) {
        dataList = body.syncPushPackage.data
        logger.debug(`[${accountId}] 从 syncPushPackage.data 获取到 ${dataList.length} 条数据`)
    } else if (Array.isArray(body.data)) {
        dataList = body.data
        logger.debug(`[${accountId}] 从 body.data 获取到 ${dataList.length} 条数据`)
    } else if (Array.isArray(body)) {
        dataList = body
        logger.debug(`[${accountId}] body 本身是数组，包含 ${dataList.length} 条数据`)
    }

    if (dataList.length === 0) {
        logger.debug(`[${accountId}] 没有数据需要处理`)
        return []
    }

    const messages: ChatMessage[] = []

    for (const item of dataList) {
        const data = typeof item === 'object' ? (item.data || item) : item
        if (!data) {
            logger.debug(`[${accountId}] 跳过空数据项`)
            continue
        }

        logger.debug(`[${accountId}] 尝试解密数据: ${typeof data === 'string' ? data.substring(0, 50) + '...' : JSON.stringify(data).substring(0, 50) + '...'}`)

        const message = decryptSyncData(data)
        if (!message) {
            logger.debug(`[${accountId}] 解密失败或非聊天消息`)
            continue
        }

        // 打印解密后的原始消息 JSON，便于分析是否包含商品信息
        try {
            const jsonPreview = JSON.stringify(message)
            logger.debug(`[${accountId}] 解密后消息 JSON 预览: ${jsonPreview.substring(0, 2000)}...`)
        } catch {
            logger.debug(`[${accountId}] 解密后消息无法序列化为 JSON`)
        }

        const chatMsg = extractChatMessage(message, myId)
        if (!chatMsg) {
            logger.debug(`[${accountId}] 提取聊天消息失败`)
            continue
        }

        logger.info(`[${accountId}] [${chatMsg.msgTime}] 收到消息 - 发送者: ${chatMsg.senderName}, chatId: ${chatMsg.chatId}, 内容: ${chatMsg.content}${chatMsg.orderId ? `, 订单ID: ${chatMsg.orderId}` : ''}${chatMsg.itemId ? `, 商品ID: ${chatMsg.itemId}` : ''}`)
        messages.push(chatMsg)

        // 如果提取到商品ID，查询对应的发货文案，并获取商品详情用于 AI 上下文
        let itemDescription: string | undefined
        let itemDetails: string | undefined
        if (chatMsg.itemId) {
            const deliveryInfo = getDeliveryContentByItemId(chatMsg.itemId, accountId)
            if (deliveryInfo) {
                logger.info(`[${accountId}] 商品 ${chatMsg.itemId} 匹配到发货规则: ${deliveryInfo.rule.name}, 文案: ${deliveryInfo.content.substring(0, 100)}${deliveryInfo.content.length > 100 ? '...' : ''}`)
            } else {
                logger.debug(`[${accountId}] 商品 ${chatMsg.itemId} 未匹配到发货规则`)
            }

            // 如果 WS 消息中没有商品标题，尝试从商品列表接口获取
            if (!chatMsg.itemTitle) {
                logger.debug(`[${accountId}] WS 消息中无商品标题，尝试从商品列表查询...`)
                const goodsTitle = await getGoodsTitleById(accountId, accountId, chatMsg.itemId)
                if (goodsTitle) {
                    logger.info(`[${accountId}] 从商品列表查到商品 ${chatMsg.itemId} 标题: ${goodsTitle}`)
                    chatMsg.itemTitle = goodsTitle
                } else {
                    logger.debug(`[${accountId}] 商品 ${chatMsg.itemId} 未在商品列表中找到`)
                }
            } else {
                logger.info(`[${accountId}] 商品 ${chatMsg.itemId} 标题（来自 WS 消息）: ${chatMsg.itemTitle}`)
            }

            // 获取商品详情，用于 AI 上下文增强
            const goodsDetail = await fetchGoodsDetail(accountId, chatMsg.itemId)
            if (goodsDetail) {
                itemDescription = goodsDetail.description || undefined
                // 将规格信息和其他详细信息组合为 itemDetails
                const detailsParts: string[] = []
                if (goodsDetail.specInfo) detailsParts.push(`规格: ${goodsDetail.specInfo}`)
                if (goodsDetail.categoryName) detailsParts.push(`分类: ${goodsDetail.categoryName}`)
                if (goodsDetail.location) detailsParts.push(`产地: ${goodsDetail.location}`)
                if (goodsDetail.postInfo) detailsParts.push(`邮费: ${goodsDetail.postInfo}`)
                if (detailsParts.length > 0) {
                    itemDetails = detailsParts.join('; ')
                }
                logger.info(`[${accountId}] 获取商品 ${chatMsg.itemId} 详情成功，description: ${itemDescription?.slice(0, 50) || '(无)'}, details: ${itemDetails || '(无)'}`)
            } else {
                logger.debug(`[${accountId}] 无法获取商品 ${chatMsg.itemId} 详情`)
            }
        }

        // 订单状态消息不触发自动回复
        if (chatMsg.isOrderMessage) {
            logger.debug(`[${accountId}] 订单状态消息，跳过自动回复检查`)
        } else {
            // 先检查是否有等待中的工作流程需要继续执行
            if (ctx.client && chatMsg.chatId) {
                const workflowHandled = await handleUserReply(
                    accountId,
                    chatMsg.chatId,
                    chatMsg.senderId,
                    chatMsg.content,
                    ctx.client
                )
                if (workflowHandled) {
                    logger.info(`[${accountId}] 用户回复已触发工作流程继续执行`)
                }
            }

            // 检查自动回复规则
            const autoReplyResult = await checkAutoReply(accountId, chatMsg, {
                itemTitle: chatMsg.itemTitle,
                // 从商品详情获取的额外信息
                itemDescription,
                itemDetails,
                chatScript: undefined
            })
            if (autoReplyResult.matched && autoReplyResult.replyContent && chatMsg.chatId && onAutoReply) {
                await onAutoReply(chatMsg.chatId, chatMsg.senderId, autoReplyResult.replyContent)
            }
        }

        if (onMessage) {
            await onMessage(accountId, chatMsg)
        }
    }

    return messages
}

/**
 * 处理 WebSocket 消息
 */
export async function processWebSocketMessage(
    msgData: any,
    ctx: MessageReceiverContext,
    sendAck: (headers: any) => void
): Promise<void> {
    const { accountId } = ctx

    try {
        const lwp = msgData.lwp || ''
        logger.debug(`[${accountId}] 收到消息: lwp=${lwp}, code=${msgData.code}, hasBody=${!!msgData.body}, hasMid=${!!msgData.headers?.mid}`)

        // RPC 响应消息 - 转发给 RPC 处理器
        if (msgData.code !== undefined || msgData.headers?.mid) {
            if (handleRpcResponse(msgData)) {
                logger.debug(`[${accountId}] 消息已被 RPC 处理器处理`)
                return
            }
            logger.debug(`[${accountId}] RPC 处理器未处理该消息，继续处理...`)
        }

        // 注册响应
        if (lwp === '/r') {
            const code = msgData.headers?.code
            if (code === '200' || code === 200) {
                logger.info(`[${accountId}] WebSocket注册成功`)
            } else {
                logger.error(`[${accountId}] WebSocket注册失败: ${JSON.stringify(msgData)}`)
            }
            return
        }

        // 同步消息 - 添加到开发调试缓冲区
        if (lwp === '/s/sync' || lwp.toLowerCase().includes('/sync')) {
            logger.debug(`[${accountId}] 收到同步消息: ${lwp}`)
            addRawMessage(accountId, msgData)
            sendAck(msgData.headers)
            await handleSyncMessage(msgData, ctx)
            return
        }

        // 推送消息 - 添加到开发调试缓冲区
        if (lwp === '/p') {
            logger.debug(`[${accountId}] 收到推送消息`)
            addRawMessage(accountId, msgData)
            sendAck(msgData.headers)
            if (msgData?.body?.syncPushPackage?.data?.length > 0 || msgData?.body) {
                await handleSyncMessage(msgData, ctx)
            }
            return
        }

        // 其他消息类型
        if (lwp) {
            logger.debug(`[${accountId}] 收到其他消息类型: ${lwp}`)
        }
    } catch (e) {
        logger.error(`[${accountId}] 处理消息异常: ${e}`)
    }
}
