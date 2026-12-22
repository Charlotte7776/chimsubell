import React from 'react';
import type {Shelter} from '../types';
import {facilityEvidenceLines} from '../domain/operations';

export function FacilityEvidence({shelter}:{shelter:Shelter}) {
  return <div className="facility-evidence">{facilityEvidenceLines(shelter).map(line=><p key={line}>{line}</p>)}<small>등록 시설 ID: {shelter.id}</small></div>;
}
