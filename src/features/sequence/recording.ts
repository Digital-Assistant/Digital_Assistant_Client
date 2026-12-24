// The shapes of a recording as the panel holds it, on top of the SDK's types.
import { getObjData } from '@udan/digital-assistant-sdk';
import type {
    CustomConfigPropTypes,
    RecordedStepMeta,
    SequenceList,
    UserClickNode,
} from '@udan/digital-assistant-sdk';

/** One recorded step. The panel adds `status` while it plays a recording. */
export interface RecordedStep extends UserClickNode {
    status?: string;
    label?: string;
}

/** The metadata of a step, as `getObjData(step.objectdata).meta` returns it. */
export type StepMeta = RecordedStepMeta & { label?: string };

/** A recording that the panel opened. */
export interface Recording extends SequenceList {
    userclicknodesSet: RecordedStep[];
}

/** The main name or an alias of a recording. */
export interface SequenceLabel {
    label: string;
    profanity?: boolean;
}

/** The permissions, status and replay delay of a recording. */
export type AdditionalParams = Record<string, unknown> & {
    slowPlaybackTime?: number | string;
    status?: number;
};

/** A recording that the panel saves: it builds `additionalParams` as an object. */
export interface SequencePayload extends SequenceList {
    additionalParams?: AdditionalParams;
}

/** The panel config; a caller may pass a part of it. */
export type PanelConfig = Partial<CustomConfigPropTypes>;

/** What the step form passes to its save and validate handlers. */
export interface StepEditData {
    title: string;
    delay?: number;
    type?: string;
    tooltip?: string;
    skipDuringPlay?: boolean;
    personalInformation?: boolean;
    number?: number;
    enableSlowReplay?: boolean;
    delaySeconds?: string;
}

/** The errors of the name and alias form; `label0` is the first alias. */
export interface SequenceFormErrors {
    name?: boolean;
    slowPlayBackTime?: boolean;
    [label: `label${number}`]: { error: boolean } | undefined;
}

/** The warnings of the name and alias form. */
export interface SequenceFormAlerts {
    name?: boolean;
    mainLabelProfanity?: boolean;
}

/**
 * The `additionalParams` of a recording as an object. The Server may send a string or `null`; either
 * one reads as no parameters, so it is never spread into an object as character-index keys.
 */
export function readAdditionalParams(
    value: SequenceList['additionalParams'],
): AdditionalParams {
    return typeof value === 'object' && value !== null ? value : {};
}

/** The text of a step in the list of recorded steps. */
export function getStepLabel(step: RecordedStep): string {
    const objData = getObjData(step?.objectdata);
    return objData?.meta?.displayText || step?.clickednodename || 'Step';
}

/**
 * The record id for the SDK calls that type it as a number (analytics, step editing). A recording's
 * id is a number or a string; it is passed on as it is.
 */
export function sdkRecordId(id: SequenceList['id']): number {
    return id as number;
}
