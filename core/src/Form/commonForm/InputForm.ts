import { Player } from "@minecraft/server";
import { ModalFormData, ModalFormResponse } from "@minecraft/server-ui";
import { createLangTextResolver, createTextResolver } from "../../textResolver";
import type { LangText } from "../../Translate/interface";
import { SAPIProForm, SAPIProFormContext } from "../form";
import { contextArgs, formHandler } from "../interface";
import { FormText } from "../lang";
import { CommonFormData, TextType } from "./commonFormInterface";
import { BaseField, FieldParseError, ValueField } from "./InputFormFields";

export interface InputFormArgs extends contextArgs {
    fields?: BaseField[];
}

/**
 * 输入表单配置
 * @template U 传递给表单的参数类型
 * @template TResult 表单解析后的数据类型
 */
export interface InputFormData<U extends InputFormArgs, TResult = any> extends CommonFormData<
    ModalFormData,
    U
> {
    /** 提交按钮文本 */
    submitButton?: TextType;

    /** 表单字段列表（输入框、开关、下拉、UI组件等） */
    fields?: BaseField[];

    /** 动态生成字段（构建表单时追加到 fields 后） */
    fieldsGenerator?: (player: Player, args: U) => BaseField[];

    /** 是否显示默认验证失败提示（默认 true） */
    validationMessage?: boolean;

    /** 玩家取消表单时回调 */
    onCancel?: formHandler<ModalFormData, U>;

    /**
     * 字段验证失败回调。
     * 若提供此函数，框架不会自动提示或重新打开表单。
     */
    onValidateFailed?: (
        ctx: SAPIProFormContext<ModalFormData, U>,
        field: ValueField<any>,
        validationMes: string | LangText
    ) => void | Promise<void>;

    /**
     * 表单整体校验（用于跨字段验证）。
     * 返回错误信息表示失败，undefined 表示通过。
     */
    validateForm?: (data: TResult) => string | LangText | undefined;

    /**
     * 表单整体校验失败回调。
     * 若提供此函数，框架不会自动提示或重新打开表单。
     */
    onFormValidateFailed?: (
        ctx: SAPIProFormContext<ModalFormData, U>,
        validationMes: string | LangText,
        data: TResult
    ) => void | Promise<void>;

    /** 所有验证通过后的提交回调 */
    onSubmit: (data: TResult, ctx: SAPIProFormContext<ModalFormData, U>) => void | Promise<void>;
}

export class InputForm<U extends InputFormArgs, TResult = any> implements SAPIProForm<
    ModalFormData,
    U
> {
    constructor(private readonly data: InputFormData<U, TResult>) {}

    builder(p: Player, args: U) {
        const form = new ModalFormData();
        const t = createTextResolver(p);
        const data = this.data;

        if (data.title) form.title(t(data.title));
        if (data.generator) data.generator(form, p, args, t);
        if (data.submitButton) form.submitButton(t(data.submitButton));

        const fields = [...(data.fields ?? []), ...(data.fieldsGenerator?.(p, args) ?? [])];

        for (let field of fields) {
            field.build(form, t);
        }

        // 保留全部字段（含 label/divider 等展示字段），与 formValues 槽位对齐
        args.fields = fields;

        return form;
    }

    async handler(res: ModalFormResponse, ctx: SAPIProFormContext<ModalFormData, U>) {
        if (res.canceled || !res.formValues) {
            await this.data.onCancel?.(res, ctx);
            return;
        }

        const fields = ctx.args.fields as BaseField[];
        const values = res.formValues;
        const t = createLangTextResolver(ctx.player);

        // 基础长度校验
        if (values.length !== fields.length) {
            ctx.player.sendMessage("§c" + t(FormText.Filed_Len_MisMatch));
            return ctx.reopen();
        }

        const result: Record<string, any> = {};
        let errorMsg: string | LangText | undefined;
        let errorField: ValueField<any> | undefined;
        let errorIndex = 0;

        // 1. 字段级解析与基础验证
        for (let i = 0; i < fields.length; i++) {
            const field = fields[i] as ValueField<any>;
            // 展示字段（label/divider 等）占据 formValues 槽位但不产生输入值，跳过
            if (!field.isValueField) continue;
            const rawValue = values[i];

            try {
                // 第一步：解析（类型检查）
                const parsed = field.parse(rawValue);

                // 第二步：验证（空值及自定义规则）
                const validateErr = field.validate(parsed);
                if (validateErr) {
                    errorMsg = validateErr;
                    errorField = field;
                    errorIndex = i;
                    break;
                }

                // 验证通过，写入结果（仅当设置了 key 时）
                const key = field.getKey();
                if (key !== undefined) {
                    result[key] = parsed;
                }
            } catch (err) {
                // 捕获 parse 抛出的具体错误
                errorField = field;
                errorIndex = i;
                errorMsg = err instanceof FieldParseError ? err.translation : FormText.UnknownError;
                break;
            }
        }

        // 处理字段验证失败
        if (errorMsg !== undefined) {
            if (this.data.onValidateFailed) {
                await this.data.onValidateFailed(ctx, errorField!, errorMsg);
            } else {
                if (this.data.validationMessage ?? true) {
                    const detail = typeof errorMsg === "string" ? errorMsg : t(errorMsg);
                    // 精准提示：字段 X 验证失败: 具体原因
                    ctx.player.sendMessage(
                        `§c${t(FormText.Field_valiErr, { index: errorIndex + 1 })}: ${detail}`
                    );
                }
                return ctx.reopen();
            }
            return;
        }

        const typedResult = result as TResult;

        // 2. 表单整体逻辑验证
        if (this.data.validateForm) {
            const formErr = this.data.validateForm(typedResult);
            if (formErr !== undefined) {
                if (this.data.onFormValidateFailed) {
                    await this.data.onFormValidateFailed(ctx, formErr, typedResult);
                } else {
                    if (this.data.validationMessage ?? true) {
                        const mes = typeof formErr === "string" ? formErr : t(formErr);
                        ctx.player.sendMessage("§c" + mes);
                    }
                    return ctx.reopen();
                }
                return;
            }
        }

        // 3. 验证全部通过，提交
        await this.data.onSubmit(typedResult, ctx);
    }
}
