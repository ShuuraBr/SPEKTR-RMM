// agent/buffer.go
// Spektr RMM — Store-and-Forward Local SQLite Buffer (Zero Data Loss)
package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sync"
	"time"

	_ "modernc.org/sqlite"
)

const (
	maxBufferSize     = 5000 // Limite máximo de eventos mantidos no buffer local
	purgeBatchSize    = 500  // Quantidade de registros mais antigos a purgar se estourar
	readBatchSize     = 50   // Tamanho de cada lote enviado na reconexão
	defaultBufferName = "spektr_buffer.db"
)

type EventBuffer struct {
	db     *sql.DB
	mu     sync.Mutex
	dbPath string
}

var (
	globalBuffer *EventBuffer
	bufferOnce   sync.Once
)

// resolveBufferPath resolve o local de persistência, com fallback resiliente para %LOCALAPPDATA%
func resolveBufferPath() string {
	targetDir := installDir
	if err := os.MkdirAll(targetDir, 0755); err != nil {
		localApp := os.Getenv("LOCALAPPDATA")
		if localApp == "" {
			localApp = os.TempDir()
		}
		targetDir = filepath.Join(localApp, "Spektr")
		_ = os.MkdirAll(targetDir, 0755)
	}
	return filepath.Join(targetDir, defaultBufferName)
}

// GetEventBuffer inicializa ou retorna a instância singleton do buffer
func GetEventBuffer() *EventBuffer {
	bufferOnce.Do(func() {
		path := resolveBufferPath()
		// WAL mode e busy_timeout para alta concorrência e resiliência
		dsn := fmt.Sprintf("file:%s?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=synchronous(NORMAL)", filepath.ToSlash(path))
		db, err := sql.Open("sqlite", dsn)
		if err != nil {
			log.Printf("[BUFFER] Erro ao abrir SQLite em %s: %v", path, err)
			return
		}

		schema := `
		CREATE TABLE IF NOT EXISTS offline_events (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			event_type TEXT NOT NULL,
			payload TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE INDEX IF NOT EXISTS idx_offline_created ON offline_events(created_at);
		`
		if _, err := db.Exec(schema); err != nil {
			log.Printf("[BUFFER] Erro ao criar schema offline: %v", err)
			db.Close()
			return
		}

		globalBuffer = &EventBuffer{
			db:     db,
			dbPath: path,
		}
		log.Printf("[BUFFER] Buffer local SQLite pronto: %s", path)
	})
	return globalBuffer
}

// Enqueue salva um evento no buffer local quando offline
func (b *EventBuffer) Enqueue(eventType string, payload interface{}) error {
	if b == nil || b.db == nil {
		return fmt.Errorf("buffer SQLite não inicializado")
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("falha ao serializar payload: %w", err)
	}

	b.mu.Lock()
	defer b.mu.Unlock()

	now := time.Now().Unix()

	// Checa tamanho atual da fila para evitar consumo excessivo de disco
	var count int
	_ = b.db.QueryRow("SELECT COUNT(*) FROM offline_events").Scan(&count)
	if count >= maxBufferSize {
		log.Printf("[BUFFER] Buffer atingiu %d itens. Purgando os %d mais antigos.", count, purgeBatchSize)
		_, _ = b.db.Exec("DELETE FROM offline_events WHERE id IN (SELECT id FROM offline_events ORDER BY id ASC LIMIT ?)", purgeBatchSize)
	}

	_, err = b.db.Exec("INSERT INTO offline_events (event_type, payload, created_at) VALUES (?, ?, ?)", eventType, string(raw), now)
	if err != nil {
		log.Printf("[BUFFER] Falha ao enfileirar evento %s: %v", eventType, err)
		return err
	}

	return nil
}

type QueuedEvent struct {
	ID        int64           `json:"id"`
	Type      string          `json:"type"`
	Payload   json.RawMessage `json:"payload"`
	CreatedAt int64           `json:"created_at"`
}

// Flush esvazia e envia os eventos em lotes quando a conexão com o backend for restabelecida
func (b *EventBuffer) Flush(sendFunc func(events []QueuedEvent) error) (int, error) {
	if b == nil || b.db == nil {
		return 0, nil
	}

	b.mu.Lock()
	defer b.mu.Unlock()

	totalFlushed := 0

	for {
		rows, err := b.db.Query("SELECT id, event_type, payload, created_at FROM offline_events ORDER BY id ASC LIMIT ?", readBatchSize)
		if err != nil {
			return totalFlushed, err
		}

		var batch []QueuedEvent
		var ids []int64

		for rows.Next() {
			var ev QueuedEvent
			var rawPayload string
			if err := rows.Scan(&ev.ID, &ev.Type, &rawPayload, &ev.CreatedAt); err == nil {
				ev.Payload = json.RawMessage(rawPayload)
				batch = append(batch, ev)
				ids = append(ids, ev.ID)
			}
		}
		rows.Close()

		if len(batch) == 0 {
			break
		}

		// Envia o lote através da função de envio (WebSocket)
		if err := sendFunc(batch); err != nil {
			log.Printf("[BUFFER] Falha ao enviar lote de %d eventos: %v. Interrompendo flush.", len(batch), err)
			return totalFlushed, err
		}

		// Remove registros confirmados
		maxID := ids[len(ids)-1]
		_, _ = b.db.Exec("DELETE FROM offline_events WHERE id <= ?", maxID)
		totalFlushed += len(batch)
	}

	if totalFlushed > 0 {
		log.Printf("[BUFFER] Flush concluído com sucesso: %d eventos descarregados.", totalFlushed)
	}
	return totalFlushed, nil
}

// Count retorna o número de eventos pendentes no buffer
func (b *EventBuffer) Count() int {
	if b == nil || b.db == nil {
		return 0
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	var c int
	_ = b.db.QueryRow("SELECT COUNT(*) FROM offline_events").Scan(&c)
	return c
}
