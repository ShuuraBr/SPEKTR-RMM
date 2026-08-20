-- machines nunca teve coluna para o snapshot de licença do Windows. O agente
-- sempre coletou isso (queryLicense() em agent/main.go), mas o backend nunca
-- salvava nem devolvia inv.license — por isso a aba "Licença Windows" sempre
-- mostrava "Instale o agente v2.45+", mesmo com o agente já em v2.5x.
ALTER TABLE machines ADD COLUMN license JSON NULL AFTER volumes;
