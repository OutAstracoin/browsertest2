import { useMemo } from 'react';
import { workbenchApi } from '../services/workbenchApi';
import type {
  CookieItem,
  InterceptorResolution,
  ProxyHeaderRule,
  RequestInterceptorConfig,
} from '../shared/types';
import type { useWorkbenchState } from './useWorkbenchState';

type WorkbenchState = ReturnType<typeof useWorkbenchState>;

/**
 * Encapsulates InspectorPanel async command handlers (proxy headers, request interceptor,
 * cookies, and log clearing) so App.tsx stays a purely declarative layout shell.
 */
export function useInspectorActions(wb: WorkbenchState) {
  return useMemo(
    () => ({
      onSaveProxyHeader: async (rule: Partial<ProxyHeaderRule>) => {
        const res = await workbenchApi.saveProxyHeader(rule);
        wb.applyWorkspaceSnapshot(res.workspace);
        wb.showToast(
          res.rule.enabled
            ? `Persistent header "${res.rule.name}" active for ${res.rule.scope === 'all' ? 'all proxy requests' : res.rule.domainPattern}.`
            : `Paused persistent header "${res.rule.name}".`,
        );
      },

      onDeleteProxyHeader: async (id: string) => {
        const res = await workbenchApi.deleteProxyHeader(id);
        wb.applyWorkspaceSnapshot(res.workspace);
        wb.showToast('Deleted persistent proxy header rule.');
      },

      onBulkProxyHeaders: async (action: 'enable-all' | 'disable-all' | 'clear') => {
        const res = await workbenchApi.bulkProxyHeaders(action);
        wb.applyWorkspaceSnapshot(res.workspace);
        wb.showToast(
          action === 'clear'
            ? 'Cleared all persistent proxy header rules.'
            : action === 'enable-all'
              ? 'Enabled all persistent proxy header rules.'
              : 'Paused all persistent proxy header rules.',
        );
      },

      onVerifyProxyHeaders: () => {
        void wb.handleNavigate('/sandbox/privacy-probe');
        wb.showToast(
          'Navigated to Privacy & Header Echo Probe — inspect Network tab to verify injected headers.',
        );
      },

      onUpdateInterceptorConfig: async (cfg: RequestInterceptorConfig) => {
        const prevEnabled = wb.interceptorConfig.enabled;
        const res = await workbenchApi.updateInterceptorConfig(cfg);
        wb.applyWorkspaceSnapshot(res.workspace);
        wb.setPendingIntercepts(res.pendingIntercepts || []);
        if (cfg.enabled !== prevEnabled) {
          wb.showToast(
            cfg.enabled
              ? 'Request Interceptor enabled — matching requests will pause for inspection.'
              : 'Request Interceptor disabled — queued requests forwarded.',
          );
        }
      },

      onResolveIntercept: async (requestId: string, resolution: InterceptorResolution) => {
        const res = await workbenchApi.resolveIntercept(requestId, resolution);
        wb.setPendingIntercepts(res.pendingIntercepts || []);
      },

      onForwardAllIntercepts: async () => {
        const res = await workbenchApi.forwardAllIntercepts();
        wb.setPendingIntercepts(res.pendingIntercepts || []);
        wb.showToast(`Forwarded ${res.forwarded} paused request(s).`);
      },

      onDropAllIntercepts: async () => {
        const res = await workbenchApi.dropAllIntercepts();
        wb.setPendingIntercepts(res.pendingIntercepts || []);
        wb.showToast(`Dropped ${res.dropped} paused request(s).`);
      },

      onAddCookie: async (cookie: CookieItem) => {
        const res = await workbenchApi.addCookie(cookie);
        wb.setCookies(res.cookies);
        wb.showToast(`Set cookie ${cookie.name}.`);
      },

      onDeleteCookie: async (name: string, domain: string, path: string) => {
        const res = await workbenchApi.deleteCookie(name, domain, path);
        wb.setCookies(res.cookies);
      },

      onClearCookies: async () => {
        const res = await workbenchApi.clearCookies();
        wb.setCookies(res.cookies);
        wb.showToast('Cleared all Chromium cookies.');
      },

      onClearLogs: async (target: 'network' | 'console') => {
        await workbenchApi.clearLogs(target);
        if (target === 'network') wb.setNetworkLogs([]);
        if (target === 'console') wb.setConsoleLogs([]);
      },
    }),
    [wb],
  );
}
