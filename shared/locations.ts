import type { CampusZone, ItemCategory } from './types.js';

export const CAMPUS_ZONES: CampusZone[] = [
  {
    id: 'main-auditorium',
    name: 'Main Auditorium & Event Hall',
    building: 'NIAT Annamacharya Block A',
    coordinates: { x: 20, y: 20 },
    handoffDesk: 'Block A Reception Security Desk'
  },
  {
    id: 'innovation-lab',
    name: 'Innovation & Hackathon Lab',
    building: 'NIAT Annamacharya Block B',
    coordinates: { x: 45, y: 25 },
    handoffDesk: 'Block B Coordinator Helpdesk'
  },
  {
    id: 'central-cafeteria',
    name: 'Central Cafeteria & Dining Court',
    building: 'Student Commons',
    coordinates: { x: 70, y: 40 },
    handoffDesk: 'Student Commons Lost & Found Counter'
  },
  {
    id: 'library-study',
    name: 'Central Library & Study Zone',
    building: 'Academic Block C',
    coordinates: { x: 35, y: 65 },
    handoffDesk: 'Library Issue & Check-in Desk'
  },
  {
    id: 'parking-gate',
    name: 'Main Gate & Parking Plaza',
    building: 'Campus Entrance',
    coordinates: { x: 85, y: 80 },
    handoffDesk: 'Main Gate Security Booth'
  },
  {
    id: 'seminar-rooms',
    name: 'Seminar & Briefing Rooms',
    building: 'NIAT Annamacharya Block A2',
    coordinates: { x: 25, y: 42 },
    handoffDesk: 'Block A Reception Security Desk'
  }
];

export const ITEM_CATEGORIES: Array<{ value: ItemCategory; label: string }> = [
  { value: 'electronics', label: 'Electronics & Chargers' },
  { value: 'wallet_id', label: 'Wallets, Cards & IDs' },
  { value: 'keys', label: 'Keys & Keychains' },
  { value: 'bag_backpack', label: 'Bags & Backpacks' },
  { value: 'accessories', label: 'Watches, Glasses & Accessories' },
  { value: 'books_notes', label: 'Notebooks & Books' },
  { value: 'water_bottle', label: 'Water Bottles & Flasks' },
  { value: 'other', label: 'Other Belongings' }
];

export function findZoneById(zoneId: string): CampusZone {
  return (
    CAMPUS_ZONES.find((zone) => zone.id === zoneId) ?? {
      id: zoneId,
      name: zoneId,
      building: 'Campus Grounds',
      coordinates: { x: 50, y: 50 },
      handoffDesk: 'Main Campus Lost & Found Desk'
    }
  );
}

/**
 * Returns a normalized 0..1 proximity score between two campus zones.
 */
export function computeLocationProximity(zoneAId: string, zoneBId: string): number {
  if (zoneAId === zoneBId) return 1.0;
  const zoneA = CAMPUS_ZONES.find((z) => z.id === zoneAId);
  const zoneB = CAMPUS_ZONES.find((z) => z.id === zoneBId);
  if (!zoneA || !zoneB) return 0.35;

  const dx = zoneA.coordinates.x - zoneB.coordinates.x;
  const dy = zoneA.coordinates.y - zoneB.coordinates.y;
  const distance = Math.hypot(dx, dy);
  const maxCampusSpan = 100;
  return Math.max(0.1, Number((1 - Math.min(distance, maxCampusSpan) / maxCampusSpan).toFixed(3)));
}
