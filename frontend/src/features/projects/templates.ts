/**
 * Starting points for a new evaluation, over this deployment's public data (USGS
 * observations, NWM forecasts and retrospective, Penn State's models). The YAML files
 * name public datasets, so they belong to the deployment, not the platform.
 */
import blank from './templates/blank.yaml?raw';
import compareModels from './templates/compare-models.yaml?raw';
import forecastByGage from './templates/forecast-by-gage.yaml?raw';
import retrospective from './templates/retrospective.yaml?raw';
import skillByLeadTime from './templates/skill-by-lead-time.yaml?raw';

export interface Template {
  id: string;
  title: string;
  blurb: string;
  text: string;
}

export const TEMPLATES: Template[] = [
  {
    id: 'forecast-by-gage',
    title: 'Forecasts by gage',
    blurb: 'NWM 3.1 short range vs USGS: each gage’s scores, by lead time and overall.',
    text: forecastByGage,
  },
  {
    id: 'skill-by-lead-time',
    title: 'Skill by lead time',
    blurb: 'NWM 3.1 medium range: how error grows with lead time, against persistence.',
    text: skillByLeadTime,
  },
  {
    id: 'compare-models',
    title: 'Compare models',
    blurb: 'Penn State’s differentiable models vs USGS daily flow: which scores best where.',
    text: compareModels,
  },
  {
    id: 'retrospective',
    title: 'Retrospective benchmark',
    blurb: 'NWM 3.0 retrospective vs USGS, hourly, per gage over the whole record.',
    text: retrospective,
  },
  {
    id: 'blank',
    title: 'Blank',
    blurb: 'The parts every evaluation has, to fill in.',
    text: blank,
  },
];
