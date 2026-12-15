import { Bell, Car, HeartPulse, MessageCircle, Phone, PhoneCall, Pill, Receipt, ShoppingBag, Siren, Stethoscope, Workflow } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Huddle, LiveIncident, Skill } from './types';

export const SKILLS: { id: Skill; label: string; icon: LucideIcon }[] = [
  { id: 'urgent', label: 'Can reach fast', icon: Siren },
  { id: 'health', label: 'Health & doctors', icon: Stethoscope },
  { id: 'money', label: 'Money & bills', icon: Receipt },
  { id: 'rides', label: 'Rides', icon: Car },
  { id: 'errands', label: 'Errands', icon: ShoppingBag },
];

export const RUN_TYPES: Record<string, { label: string; icon: LucideIcon }> = {
  emergency: { label: 'Emergency', icon: Siren },
  medical: { label: 'Medical', icon: HeartPulse },
  talk: { label: 'Wants to talk', icon: MessageCircle },
  check_in: { label: 'Check-in call', icon: PhoneCall },
  reminder: { label: 'Reminder', icon: Bell },
  medicine: { label: 'Medicine', icon: Pill },
  ride: { label: 'Ride', icon: Car },
  bill: { label: 'Bill', icon: Receipt },
  doctor_visit: { label: 'Doctor visit', icon: Stethoscope },
  errand: { label: 'Errand', icon: ShoppingBag },
  lonely: { label: 'Wants company', icon: Phone },
};

export const runType = (type: string) => RUN_TYPES[type] ?? { label: type, icon: Workflow };

export const RUN_STATUS: Record<Huddle['status'], { label: string; tone: 'live' | 'open' | 'done' | 'off' }> = {
  finding: { label: 'Finding someone', tone: 'live' },
  connected: { label: 'On the call', tone: 'live' },
  waiting: { label: 'Waiting for a helper', tone: 'open' },
  taken: { label: 'Someone is on it', tone: 'open' },
  done: { label: 'Done', tone: 'done' },
  cancelled: { label: 'Cancelled', tone: 'off' },
};

export const LIVE_STATUS: Record<LiveIncident['status'], string> = {
  ringing: 'Ringing the circle',
  claimed: 'Someone said yes',
  connected: 'Connected to the call',
  unanswered: 'Nobody answered yet',
  closed: 'Closed',
};
