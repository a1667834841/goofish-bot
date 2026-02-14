/**
 * 对话数据仓库
 */

import { db } from './connection.js'
import { emitConversationsUpdated } from '../core/event-emitter.js'
import type {
    DbConversation,
    DbConversationMessage,
    UpsertConversationParams,
    AddConversationMessageParams
} from '../types/index.js'

// 获取对话列表（分页）
export function getConversations(limit = 20, offset = 0): DbConversation[] {
    const stmt = db.prepare(`
        SELECT account_id, chat_id, user_id, user_name, user_avatar, last_message, last_time, unread
        FROM conversations ORDER BY last_time DESC LIMIT ? OFFSET ?
    `)
    return stmt.all(limit, offset) as DbConversation[]
}

// 获取对话总数
export function getConversationCount(): number {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM conversations')
    return (stmt.get() as { count: number }).count
}

// 获取单个对话
export function getConversation(accountId: string, chatId: string): DbConversation | undefined {
    const stmt = db.prepare('SELECT * FROM conversations WHERE account_id = ? AND chat_id = ?')
    return stmt.get(accountId, chatId) as DbConversation | undefined
}

// 创建或更新对话（不触发事件，由调用方统一触发）
export function upsertConversation(conv: UpsertConversationParams, emitEvent = true) {
    const existing = getConversation(conv.accountId, conv.chatId)
    if (existing) {
        const stmt = db.prepare(`
            UPDATE conversations SET
                user_name = ?, user_avatar = COALESCE(?, user_avatar),
                last_message = ?, last_time = ?, unread = unread + ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE account_id = ? AND chat_id = ?
        `)
        stmt.run(conv.userName, conv.userAvatar, conv.lastMessage, conv.lastTime, conv.unread || 0, conv.accountId, conv.chatId)
    } else {
        const stmt = db.prepare(`
            INSERT INTO conversations (account_id, chat_id, user_id, user_name, user_avatar, last_message, last_time, unread)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `)
        stmt.run(conv.accountId, conv.chatId, conv.userId, conv.userName, conv.userAvatar || null, conv.lastMessage, conv.lastTime, conv.unread || 0)
    }
    if (emitEvent) {
        emitConversationsUpdated()
    }
}

// 更新用户头像
export function updateConversationAvatar(accountId: string, chatId: string, avatar: string) {
    const stmt = db.prepare('UPDATE conversations SET user_avatar = ? WHERE account_id = ? AND chat_id = ?')
    stmt.run(avatar, accountId, chatId)
}

// 直接设置未读数（用于同步时替换，而不是累加）
export function updateConversationUnread(accountId: string, chatId: string, unread: number) {
    const stmt = db.prepare('UPDATE conversations SET unread = ? WHERE account_id = ? AND chat_id = ?')
    stmt.run(unread, accountId, chatId)
}

// 标记已读
export function markConversationRead(accountId: string, chatId: string) {
    const stmt = db.prepare('UPDATE conversations SET unread = 0 WHERE account_id = ? AND chat_id = ?')
    stmt.run(accountId, chatId)
    emitConversationsUpdated()
}

// 获取对话消息（分页）
export function getConversationMessages(accountId: string, chatId: string, limit = 50, beforeId?: number): DbConversationMessage[] {
    if (beforeId) {
        const stmt = db.prepare(`
            SELECT * FROM conversation_messages
            WHERE account_id = ? AND chat_id = ? AND id < ?
            ORDER BY created_at DESC LIMIT ?
        `)
        return (stmt.all(accountId, chatId, beforeId, limit) as DbConversationMessage[]).reverse()
    }
    const stmt = db.prepare(`
        SELECT * FROM conversation_messages
        WHERE account_id = ? AND chat_id = ?
        ORDER BY created_at DESC LIMIT ?
    `)
    return (stmt.all(accountId, chatId, limit) as DbConversationMessage[]).reverse()
}

// 获取对话消息总数
export function getConversationMessageCount(accountId: string, chatId: string): number {
    const stmt = db.prepare('SELECT COUNT(*) as count FROM conversation_messages WHERE account_id = ? AND chat_id = ?')
    return (stmt.get(accountId, chatId) as { count: number }).count
}

// 添加消息
export function addConversationMessage(msg: AddConversationMessageParams): number {
    const stmt = db.prepare(`
        INSERT INTO conversation_messages (account_id, chat_id, sender_id, sender_name, content, msg_time, msg_id, direction, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const result = stmt.run(msg.accountId, msg.chatId, msg.senderId, msg.senderName, msg.content, msg.msgTime, msg.msgId || null, msg.direction, Date.now())
    emitConversationsUpdated()
    return result.lastInsertRowid as number
}

// 添加消息（去重，msg_id 已存在则跳过）
export function addConversationMessageSafe(msg: AddConversationMessageParams): number | null {
    if (msg.msgId) {
        const existing = db.prepare(
            'SELECT id FROM conversation_messages WHERE msg_id = ?'
        ).get(msg.msgId) as { id: number } | undefined
        if (existing) return null
    }

    const stmt = db.prepare(`
        INSERT OR IGNORE INTO conversation_messages (account_id, chat_id, sender_id, sender_name, content, msg_time, msg_id, direction, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const result = stmt.run(msg.accountId, msg.chatId, msg.senderId, msg.senderName, msg.content, msg.msgTime, msg.msgId || null, msg.direction, Date.now())
    if (result.changes > 0) {
        return result.lastInsertRowid as number
    }
    return null
}

// 批量添加消息（事务 + 去重）
export function batchAddConversationMessages(msgs: AddConversationMessageParams[]): number {
    if (msgs.length === 0) return 0

    const insertStmt = db.prepare(`
        INSERT OR IGNORE INTO conversation_messages (account_id, chat_id, sender_id, sender_name, content, msg_time, msg_id, direction, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    let inserted = 0
    const now = Date.now()

    const transaction = db.transaction(() => {
        for (const msg of msgs) {
            const result = insertStmt.run(
                msg.accountId, msg.chatId, msg.senderId, msg.senderName,
                msg.content, msg.msgTime, msg.msgId || null, msg.direction, now
            )
            if (result.changes > 0) inserted++
        }
    })

    transaction()

    if (inserted > 0) {
        emitConversationsUpdated()
    }

    return inserted
}

// 获取/更新同步状态
export function getSyncStatus(accountId: string, chatId: string): { lastSyncTime: number | null; lastMsgId: string | null; lastCursor: number | null; syncState: string } | undefined {
    const stmt = db.prepare('SELECT last_sync_time, last_msg_id, last_cursor, sync_state FROM sync_status WHERE account_id = ? AND chat_id = ?')
    const row = stmt.get(accountId, chatId) as any
    if (!row) return undefined
    return {
        lastSyncTime: row.last_sync_time,
        lastMsgId: row.last_msg_id,
        lastCursor: row.last_cursor,
        syncState: row.sync_state,
    }
}

export function upsertSyncStatus(accountId: string, chatId: string, data: { lastSyncTime?: number; lastMsgId?: string; lastCursor?: number; syncState?: string }) {
    const existing = getSyncStatus(accountId, chatId)
    if (existing) {
        const stmt = db.prepare(`
            UPDATE sync_status SET
                last_sync_time = COALESCE(?, last_sync_time),
                last_msg_id = COALESCE(?, last_msg_id),
                last_cursor = COALESCE(?, last_cursor),
                sync_state = COALESCE(?, sync_state),
                updated_at = CURRENT_TIMESTAMP
            WHERE account_id = ? AND chat_id = ?
        `)
        stmt.run(data.lastSyncTime ?? null, data.lastMsgId ?? null, data.lastCursor ?? null, data.syncState ?? null, accountId, chatId)
    } else {
        const stmt = db.prepare(`
            INSERT INTO sync_status (account_id, chat_id, last_sync_time, last_msg_id, last_cursor, sync_state)
            VALUES (?, ?, ?, ?, ?, ?)
        `)
        stmt.run(accountId, chatId, data.lastSyncTime ?? null, data.lastMsgId ?? null, data.lastCursor ?? null, data.syncState ?? 'pending')
    }
}
