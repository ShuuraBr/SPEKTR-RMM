-- Dá visibilidade em tempo real de update de agente no painel. Antes disso,
-- machines.agent_version só era escrito pelo inventário completo (a cada 6h),
-- então mesmo um auto-update bem-sucedido ficava invisível no painel por até
-- 6h. Também não existia nenhum sinal de "atualização em andamento".
ALTER TABLE machines ADD COLUMN agent_update_target VARCHAR(20) NULL AFTER agent_version;
