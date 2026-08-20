-- software_inventory nunca teve a coluna size_kb, mas o backend sempre
-- insere nela (backend/src/index.ts, saveInventory) — todo INSERT de
-- software falhava com "Unknown column 'size_kb'", zerando a contagem de
-- software de toda máquina e abortando o resto daquele ciclo de inventário
-- (volumes, hash de hardware, geolocalização) por estar na mesma função.
ALTER TABLE software_inventory ADD COLUMN size_kb INT UNSIGNED NULL AFTER install_date;
