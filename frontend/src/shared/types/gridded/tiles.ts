export type PolygonFeatures = PolygonFeatureProps[];

export type PolygonFeatureProps = {
  [prop: string]: unknown;
  location_key: string;
  name: string;
};
