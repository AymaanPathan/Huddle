import { Car, ShoppingBag, Siren, Stethoscope, Wallet } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Skill } from '../lib/types';

export const SKILLS: { id: Skill; label: string; icon: LucideIcon }[] = [
  { id: 'urgent', label: 'Urgent, in person', icon: Siren },
  { id: 'health', label: 'Health and doctors', icon: Stethoscope },
  { id: 'money', label: 'Money and bills', icon: Wallet },
  { id: 'rides', label: 'Rides', icon: Car },
  { id: 'errands', label: 'Pickups and errands', icon: ShoppingBag },
];
