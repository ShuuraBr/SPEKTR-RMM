import { NextResponse } from 'next/server';
import { APP_VERSION, PLATFORM_INFO, SITE_URL } from '@/lib/agent-content';

const SERVER_CARD = {
  $schema: 'https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json',
  version: '1.0',
  protocolVersion: '2025-06-18',
  name: 'spektr-rmm',
  title: 'Spektr RMM',
  description: PLATFORM_INFO.tagline,
  serverInfo: {
    name: 'spektr-rmm',
    title: 'Spektr RMM',
    version: APP_VERSION,
    description:
      'Plataforma corporativa RMM (Remote Monitoring & Management) da Objetiva Atacadista da Construção.',
    websiteUrl: `${SITE_URL}/`,
  },
  transport: {
    type: 'streamable-http',
    endpoint: `${SITE_URL}/api/mcp`,
  },
  endpoint: `${SITE_URL}/api/mcp`,
  documentationUrl: `${SITE_URL}/llms.txt`,
  authentication: {
    required: false,
    schemes: [],
  },
  capabilities: {
    tools: { listChanged: false },
    resources: { subscribe: false, listChanged: false },
    prompts: { listChanged: false },
  },
  tools: [
    {
      name: 'get_platform_info',
      description:
        'Retorna visão geral técnica, versão, recursos principais, planos em BRL e URLs públicas do Spektr RMM.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
    {
      name: 'get_contact_info',
      description:
        'Retorna canais oficiais de suporte, contato comercial, DPO/LGPD e perfis oficiais da Objetiva Atacadista / Spektr RMM.',
      inputSchema: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  ],
  resources: [
    {
      uri: `${SITE_URL}/llms.txt`,
      name: 'Spektr RMM llms.txt',
      description: 'Resumo estruturado em Markdown da plataforma Spektr RMM.',
      mimeType: 'text/markdown',
    },
  ],
};

export async function GET() {
  return NextResponse.json(SERVER_CARD, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
