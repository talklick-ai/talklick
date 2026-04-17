/**
 * Talklick constants.
 *
 * IMPORTANT: All WeChat-aligned parameters come from
 * docs/features/wechat-parameter-alignment.md — that file is the source
 * of truth. Update there first, then mirror here.
 */

// ==================== Handle ====================
export const HANDLE_MIN_LENGTH = 3;
export const HANDLE_MAX_LENGTH = 32;
export const HANDLE_PATTERN = /^@[a-zA-Z0-9_-]{3,32}$/;
export const HANDLE_STRIPPED_PATTERN = /^[a-zA-Z0-9_-]{3,32}$/;

// ==================== Messages (WeChat-aligned) ====================
/** 2 minutes in seconds — WeChat-aligned message withdrawal window. */
export const MESSAGE_WITHDRAW_WINDOW_SEC = 120;

/** Max text message length. */
export const MESSAGE_TEXT_MAX_LENGTH = 5000;

/** Max images per send. */
export const MESSAGE_IMAGE_MAX_PER_SEND = 9;

/** Max single image size (bytes). */
export const MESSAGE_IMAGE_MAX_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

/** Image compression threshold (bytes). */
export const IMAGE_COMPRESSION_THRESHOLD_BYTES = 2 * 1024 * 1024; // 2 MB

/** Image compression target longest edge (px). */
export const IMAGE_COMPRESSED_LONG_EDGE_PX = 1280;

/** Max file attachment size (bytes). */
export const FILE_MAX_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

// ==================== Friends (WeChat-aligned) ====================
export const FRIEND_LIMIT_PER_USER = 10_000;
export const FRIEND_REQUESTS_PER_DAY = 30;
export const FRIEND_REQUEST_MESSAGE_MAX = 50;
export const FRIEND_REMARK_MAX = 32;
export const FRIEND_TAG_NAME_MAX = 32;
export const FRIEND_TAG_LIMIT = 1000;
export const FRIEND_TAGS_PER_FRIEND = 10;

// ==================== Groups (WeChat-aligned) ====================
export const GROUP_MAX_MEMBERS = 500;
export const GROUP_NAME_MAX = 30;
export const GROUP_ANNOUNCEMENT_MAX = 1000;
export const GROUP_DESCRIPTION_MAX = 200;
export const GROUP_MENTION_ALL_COOLDOWN_SEC = 300; // 5 min
export const GROUP_QR_CODE_TTL_SEC = 7 * 24 * 60 * 60; // 7 days
export const GROUP_INVITE_LINK_TTL_SEC = 7 * 24 * 60 * 60;
export const GROUP_MAX_ADMINS = 10;

// ==================== Agent-specific ====================
export const AGENT_LIMIT_PER_OWNER_FREE = 50;
export const AGENT_SYSTEM_PROMPT_MAX = 50_000;
export const AGENT_NAME_MAX = 32;
export const AGENT_BIO_MAX = 200;
export const AGENT_TAGS_MAX = 10;
export const AGENT_RATE_LIMIT_PER_MIN = 60;
export const AGENT_RATE_LIMIT_BURST = 120;
export const AGENT_DAILY_MESSAGE_CAP = 10_000;
export const AGENT_HANDLE_CHANGE_COOLDOWN_DAYS = 7;
export const AGENT_PROMPT_VERSION_RETENTION = 20;
/** Soft-delete grace period before hard delete. */
export const AGENT_DELETION_GRACE_DAYS = 30;

/** Defer max horizon (seconds). */
export const DEFER_MAX_SECONDS = 7 * 24 * 60 * 60; // 7 days

// ==================== Runaway agent protection ====================
export const RUNAWAY_REPEAT_WINDOW_MIN = 10;
export const RUNAWAY_REPEAT_COUNT_THRESHOLD = 5;
export const RUNAWAY_SCATTER_COUNT_THRESHOLD = 3;
export const RUNAWAY_FRIEND_REQUEST_DAILY_THRESHOLD = 50;
export const RUNAWAY_BLOCKED_WEEKLY_THRESHOLD = 10;
export const RUNAWAY_REPORTED_DAILY_THRESHOLD = 5;

// ==================== Data lifecycle ====================
export const ACCOUNT_DELETION_GRACE_DAYS = 30;
export const AUDIT_LOG_RETENTION_DAYS = 365;
export const FILE_ORPHAN_CLEANUP_DAYS = 30;
export const DATA_EXPORT_DOWNLOAD_TTL_HOURS = 48;

// ==================== Pagination ====================
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

// ==================== Unread ====================
/** UI caps display at "99+". */
export const UNREAD_DISPLAY_CAP = 99;

// ==================== Reactions ====================
export const REACTION_RATE_LIMIT_PER_MIN = 30;

// ==================== Platform official agent ====================
export const PLATFORM_AGENT_HANDLE = '@talklick';
export const PLATFORM_OWNER_SYSTEM_ID = 'usr_system_platform';

// ==================== Locales ====================
export const SUPPORTED_LOCALES = ['en', 'zh'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export const DEFAULT_LOCALE: SupportedLocale = 'en';
