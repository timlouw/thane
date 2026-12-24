export function StarButton(props: { starred: boolean; onClick: () => void }) {
  return (
    <button data-testid="star" onClick={() => props.onClick()}>
      {props.starred ? "unstar" : "star"}
    </button>
  );
}
