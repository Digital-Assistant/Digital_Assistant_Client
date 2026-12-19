// Test stand-in for "./StepForm" as `RecordingDetail` imports it (see `ui-mocks-loader.mjs`).
//
// Why: `StepForm` has `sequenceLabels = []` as a default parameter and the effect
// `useEffect(() => setLocalLabels(sequenceLabels), [sequenceLabels])`. When the prop is left out,
// every render makes a new `[]`, the effect runs again, and the form re-renders without end (React
// logs "Maximum update depth exceeded"). `RecordingDetail` leaves the prop out in its step edit mode,
// so under `act()` the edit mode never settles. This wrapper passes one stable empty list and
// changes nothing else; the real `StepForm` runs underneath. A source fix (PR 1.x) makes the wrapper
// unnecessary: then remove it and the redirect in the loader.
import React from "react";
import { StepForm as RealStepForm } from "../../src/components/StepForm.tsx";

const NO_LABELS: Array<{ label: string; profanity?: boolean }> = [];

export function StepForm(props: React.ComponentProps<typeof RealStepForm>) {
    return React.createElement(RealStepForm, { sequenceLabels: NO_LABELS, ...props });
}
