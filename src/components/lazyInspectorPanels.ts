import { lazyWithRetry } from './PanelErrorBoundary';

// The inspector subtabs and the full workbench panels share the same loaders.
export const ConsoleTerminalPanel = lazyWithRetry(() =>
  import('./ConsoleTerminalPanel').then((m) => ({ default: m.ConsoleTerminalPanel })),
);
export const GraphQLInspectorPanel = lazyWithRetry(() =>
  import('./GraphQLInspectorPanel').then((m) => ({ default: m.GraphQLInspectorPanel })),
);
export const WebSocketInspectorPanel = lazyWithRetry(() =>
  import('./WebSocketInspectorPanel').then((m) => ({ default: m.WebSocketInspectorPanel })),
);
