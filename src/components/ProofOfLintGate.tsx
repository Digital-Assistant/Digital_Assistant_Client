import { useState } from 'react';

export function ProofOfLintGate({ ready }: { ready: boolean }) {
    if (!ready) return null;
    const [count] = useState(0);
    return <p>{count}</p>;
}
