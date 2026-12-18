'use client';

import { useEffect } from 'react';
import { CONTACT_INFO, PLATFORM_INFO } from '@/lib/agent-content';

interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args?: Record<string, unknown>) => Promise<unknown> | unknown;
}

interface NavigatorModelContext {
  registerTool?: (tool: WebMcpToolDefinition) => void;
  unregisterTool?: (name: string) => void;
}

const PUBLIC_NAV_TARGETS: Record<string, string> = {
  login: '/login',
  register: '/register',
  sobre: '/sobre',
  contato: '/contato',
  termos: '/termos',
  privacidade: '/privacidade',
  llms: '/llms.txt',
};

export default function WebMcpRegistrar() {
  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    const modelContext = (navigator as Navigator & { modelContext?: NavigatorModelContext })
      .modelContext;
    if (!modelContext || typeof modelContext.registerTool !== 'function') return;

    const tools: WebMcpToolDefinition[] = [
      {
        name: 'get_platform_info',
        description:
          'Retorna informações técnicas, versão, recursos, planos em BRL e links públicos da plataforma Spektr RMM.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        execute: async () => PLATFORM_INFO,
      },
      {
        name: 'get_contact_info',
        description:
          'Retorna canais oficiais de suporte, contato comercial, DPO/LGPD e links institucionais do Spektr RMM.',
        inputSchema: {
          type: 'object',
          properties: {},
          additionalProperties: false,
        },
        execute: async () => CONTACT_INFO,
      },
      {
        name: 'navigate_public_page',
        description:
          'Navega para uma página pública do Spektr RMM (login, register, sobre, contato, termos, privacidade ou llms).',
        inputSchema: {
          type: 'object',
          properties: {
            page: {
              type: 'string',
              enum: Object.keys(PUBLIC_NAV_TARGETS),
              description: 'Identificador da página pública de destino.',
            },
          },
          required: ['page'],
          additionalProperties: false,
        },
        execute: async (args) => {
          const page = typeof args?.page === 'string' ? args.page : '';
          const target = PUBLIC_NAV_TARGETS[page];
          if (!target) {
            return { ok: false, error: `Unknown page: ${page}` };
          }
          window.location.assign(target);
          return { ok: true, navigatedTo: target };
        },
      },
    ];

    const registered: string[] = [];
    for (const tool of tools) {
      try {
        modelContext.registerTool(tool);
        registered.push(tool.name);
      } catch {
        // Ignore duplicate or unsupported tool registration errors across browser implementations.
      }
    }

    return () => {
      if (typeof modelContext.unregisterTool !== 'function') return;
      for (const name of registered) {
        try {
          modelContext.unregisterTool(name);
        } catch {
          // Ignore cleanup errors.
        }
      }
    };
  }, []);

  return null;
}
