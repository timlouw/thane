import type { usePeople } from './usePeople';

type Props = {
  people: ReturnType<typeof usePeople>;
  pickedId: number | null;
  onPick: (id: number) => void;
};

export function PeopleList({ people: { rows, error, reload }, pickedId, onPick }: Props) {
  let content;
  if (rows === null) {
    content =
      error === null ? (
        <p>loading people</p>
      ) : (
        <>
          <p>people error: {error}</p>
          <button type="button" data-testid="retry-people" onClick={reload}>
            Retry
          </button>
        </>
      );
  } else {
    content = (
      <>
        <button type="button" data-testid="refresh" onClick={reload}>
          Refresh
        </button>
        {error !== null && <p>could not refresh: {error}</p>}
        <ul>
          {rows.map((person) => (
            <li key={person.id}>
              <button
                type="button"
                data-testid="person"
                aria-current={person.id === pickedId ? 'true' : undefined}
                onClick={() => onPick(person.id)}
              >
                {person.name}
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return <section data-testid="people">{content}</section>;
}
