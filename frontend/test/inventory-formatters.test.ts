import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyNetworkInterfaces,
  formatRamSlot,
  formatUptimeDetails,
  getCleanBiosSerial,
  parseWmiDate,
  safeNum,
} from '../lib/inventory-formatters.ts';

test('parseWmiDate parses CIM timestamps, BR dates and safely handles invalid inputs', () => {
  assert.equal(parseWmiDate('20211027000000.000000+000'), '27/10/2021');
  assert.equal(parseWmiDate('16/08/2023'), '16/08/2023');
  assert.equal(parseWmiDate(null), 'N/D');
  assert.equal(parseWmiDate('Invalid Date'), 'N/D');
});

test('getCleanBiosSerial falls back to baseboard serial when BIOS reports OEM placeholders', () => {
  assert.equal(getCleanBiosSerial('System Serial Number', '220191707101055'), '220191707101055 (Placa-Mãe)');
  assert.equal(getCleanBiosSerial('Default string', 'MB-9988'), 'MB-9988 (Placa-Mãe)');
  assert.equal(getCleanBiosSerial('DELL-ABC123', 'MB-9988'), 'DELL-ABC123');
  assert.equal(getCleanBiosSerial('', ''), 'N/D');
});

test('formatRamSlot handles ChannelA/B, Bank 0/1 and null items without throwing', () => {
  assert.equal(formatRamSlot({ slot: 'Controller0-ChannelA' }, 0), 'Slot 1 (Canal A / DIMM 1)');
  assert.equal(formatRamSlot({ slot: 'Controller0-ChannelB' }, 1), 'Slot 2 (Canal B / DIMM 2)');
  assert.equal(formatRamSlot({ bank: 'Bank 1' }, 1), 'Slot 2 (Canal B / DIMM 2)');
  assert.equal(formatRamSlot(null, 2), 'Slot 3');
});

test('classifyNetworkInterfaces categorizes wired, wifi and VPN adapters and flags primary gateway', () => {
  const res = classifyNetworkInterfaces([
    { description: 'Intel(R) Wi-Fi 6 AX201', ssid: 'CorpWiFi', ip_addresses: '["192.168.10.22"]', gateway: '192.168.10.1', mac_address: 'AA:BB:CC:DD:EE:FF' },
    { description: 'WireGuard Tunnel', ip_addresses: ['10.8.0.2'], gateway: '0.0.0.0', mac_address: '00:00:00:00:00:00' },
  ]);
  assert.equal(res[0].type, 'wireless');
  assert.equal(res[0].isPrimary, true);
  assert.equal(res[0].label, '📶 Wi-Fi: CorpWiFi');
  assert.equal(res[1].type, 'vpn');
  assert.equal(res[1].isPrimary, false);
});

test('formatUptimeDetails classifies healthy/normal/warning/critical tiers and safeNum formats numbers', () => {
  assert.equal(formatUptimeDetails(12).status, 'healthy');
  assert.equal(formatUptimeDetails(48).status, 'normal');
  assert.equal(formatUptimeDetails(200).status, 'warning');
  assert.equal(formatUptimeDetails(400).status, 'critical');
  assert.equal(safeNum(12.345, 1), '12.3');
  assert.equal(safeNum(null, 1), '—');
});
