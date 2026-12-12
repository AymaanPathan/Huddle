// Hard-coded demo family until the care-plan database arrives (Day 9).

export interface Contact {
  name: string;
  relation: string;
  city: string;
  timeZone: string;
}

export interface ParentProfile {
  name: string;
  /** How the AI addresses the parent on the phone. */
  address: string;
  city: string;
  timeZone: string;
  contacts: Contact[];
}

export const demoProfile: ParentProfile = {
  name: 'Ramesh Patel',
  address: 'Ramesh-ji',
  city: 'Vadodara',
  timeZone: 'Asia/Kolkata',
  contacts: [
    { name: 'Priya', relation: 'daughter', city: 'Ahmedabad', timeZone: 'Asia/Kolkata' },
    { name: 'Rahul', relation: 'son', city: 'San Jose, California', timeZone: 'America/Los_Angeles' },
    { name: 'Mehta-ji', relation: 'neighbour', city: 'Vadodara (next door)', timeZone: 'Asia/Kolkata' },
  ],
};
