import "../styles/AvailabilityNotice.css";

function AvailabilityNotice({
  heading,
  operatingHours,
  closedMessage,
}) {
  return (
    <div className="availability-closed-notice" role="status">
      <strong>{heading}</strong>
      <p>Operating hours: {operatingHours}</p>
      {closedMessage && <p>{closedMessage}</p>}
    </div>
  );
}

export default AvailabilityNotice;
