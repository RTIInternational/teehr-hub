import { useState } from 'react';
import { Form } from 'react-bootstrap';

type LeadTimeRangeSliderProps = {
  leadTimeBins: string[];
  selectedLeadTimeBin?: string | null;
  onCommit: (nextBin: string) => void;
};

const LeadTimeRangeSlider = ({
  leadTimeBins,
  selectedLeadTimeBin,
  onCommit,
}: LeadTimeRangeSliderProps) => {
  const initialIndex = Math.max(
    leadTimeBins.findIndex((bin) => bin === selectedLeadTimeBin),
    0
  );
  const [pendingIndex, setPendingIndex] = useState(initialIndex);
  const pendingBin = leadTimeBins[pendingIndex];

  const commitPendingSelection = () => {
    if (pendingBin && pendingBin !== selectedLeadTimeBin) onCommit(pendingBin);
  };

  return (
    <>
      <Form.Label className="small fw-bold">
        Lead time: {pendingBin ?? 'No lead time bins available'}
      </Form.Label>
      <Form.Range
        min={0}
        max={Math.max(leadTimeBins.length - 1, 0)}
        step={1}
        disabled={leadTimeBins.length === 0}
        value={pendingIndex}
        onChange={(e) => setPendingIndex(Number(e.target.value))}
        onPointerUp={commitPendingSelection}
        onKeyUp={commitPendingSelection}
      />
    </>
  );
};

type LeadTimeRangeFilterProps = {
  /** The bins' labels, in order (`(0h, 6h]`, ...). */
  leadTimeBins: string[];
  selectedLeadTimeBin?: string | null;
  onCommit: (nextBin: string) => void;
};

const LeadTimeRangeFilter = ({
  leadTimeBins,
  selectedLeadTimeBin,
  onCommit,
}: LeadTimeRangeFilterProps) => (
  <LeadTimeRangeSlider
    key={`${leadTimeBins.join('|')}:${selectedLeadTimeBin ?? 'none'}`}
    leadTimeBins={leadTimeBins}
    selectedLeadTimeBin={selectedLeadTimeBin}
    onCommit={onCommit}
  />
);

export default LeadTimeRangeFilter;
