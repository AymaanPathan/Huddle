import { Lamp } from './Lamp';

export function Locked() {
  return (
    <div className="gate">
      <Lamp size={56} />
      <h1>This page is just for the family.</h1>
      <p>
        Open it with your private family link. The link is shown where the Huddle server is running, or ask whoever set
        Huddle up.
      </p>
    </div>
  );
}

export function Opening({ failed }: { failed: boolean }) {
  return (
    <div className="gate" role="status">
      <Lamp size={56} />
      <h1>{failed ? "Can't reach Huddle." : 'Opening…'}</h1>
      {failed && <p>The Huddle server may be off. This page keeps trying by itself.</p>}
    </div>
  );
}
