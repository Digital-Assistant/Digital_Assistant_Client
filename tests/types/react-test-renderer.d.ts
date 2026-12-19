/**
 * The part of `react-test-renderer` that the tests use. The package ships no types and the
 * repo adds no `@types` package for a test helper; extend this when a test needs more.
 */
declare module 'react-test-renderer' {
    import type { ReactElement } from 'react';

    namespace TestRenderer {
        interface ReactTestInstance {
            props: {
                onClick: () => void;
                disabled?: boolean;
                [key: string]: unknown;
            };
            children: (ReactTestInstance | string)[];
            findByProps(props: Record<string, unknown>): ReactTestInstance;
            findAllByProps(props: Record<string, unknown>): ReactTestInstance[];
            findAllByType(type: string): ReactTestInstance[];
        }

        interface ReactTestRenderer {
            root: ReactTestInstance;
            toJSON(): unknown;
            update(element: ReactElement): void;
            unmount(): void;
        }

        function create(element: ReactElement): ReactTestRenderer;
        function act(callback: () => Promise<void> | void): Promise<void>;
    }

    export = TestRenderer;
}
