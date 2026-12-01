import type { JsonObject } from "./types.js";
type ReactiveToolParameter = {
    name: string;
    required?: boolean;
    requiredWhen?: string;
    allowedValues?: string[];
    description: string;
};
export type ReactiveToolSpec = {
    name: string;
    command: string;
    route: string;
    status: "canonical" | "deprecated";
    purpose: string;
    parameters: ReactiveToolParameter[];
    exampleArgs: string[];
};
export declare const REACTIVE_TOOL_SPECS: readonly ReactiveToolSpec[];
/**
 * 模型可见面 = 未标 deprecated 的那些。
 *
 * ⚠️ **只从广告面过滤，不从执行面过滤**（`executeStructuredToolCall` 仍按名查找
 * 全量 `REACTIVE_TOOL_SPECS`）。理由：模型的 prompt 可能是缓存的、CLI 路径也仍在，
 * 从执行面摘掉会让在途调用直接失败；而从广告面摘掉只是不再主动推荐。
 *
 * 为什么现在做：`status: "deprecated"` 这个字段此前**没有任何消费者** —— 全仓
 * `tool-registry.ts` 与 `harness/prompt.ts` 里一个 `deprecated` 都没有，所以标了
 * 也照样进模型面。而 CLAUDE.md 的消息面收敛写着 `reply_parent` / `reply_user`
 * 「待 agent_action_logs 调用归零 ≥2 周后物理退役」—— 在一直主动推荐它们的前提下，
 * 那个归零窗口**永远开始不了**。这条修改让那个字段真正生效，退役计时才有可能起算。
 *
 * 替代品都在（`message_parent` / `send_message`，见上面的 spec 表），且这两条的
 * `purpose` 文案本来就写着 "Prefer message-parent / Prefer send-message"。
 */
export declare function modelVisibleReactiveToolSpecs(): readonly ReactiveToolSpec[];
export declare function buildReactiveToolProtocol(commandPrefix: string): JsonObject[];
export declare function validateReactiveToolCall(endpoint: string, body: JsonObject, options?: {
    strict?: boolean;
}): void;
export {};
