/**
 * PMTiles archives on maps: one `pmtiles://` protocol for the whole app, and a source that
 * reads an archive from the API with the signed-in user's token.
 *
 * MapLibre keeps one handler per protocol, so every map registers its archives with the
 * one {@link pmtilesProtocol} (a second `addProtocol('pmtiles', …)` would replace the
 * first, and that map's archives would then be fetched without a token). The Protocol
 * keys an archive by its exact URL and falls back to an unauthenticated fetch for a URL
 * it doesn't know, so register an archive before adding its source, with the same URL.
 */

import maplibregl from 'maplibre-gl';
import { PMTiles, Protocol, type RangeResponse, type Source } from 'pmtiles';

import { ensureFreshToken, getKeycloak } from '@/shared/auth';

import { CONTROL_PLANE_URL } from './v1/client';

export const pmtilesProtocol = new Protocol();
maplibregl.addProtocol('pmtiles', pmtilesProtocol.tile);

/** An archive read by `Range` requests, each with a fresh token (a map reads for as long
 * as it's open; tokens last minutes). */
export class AuthedSource implements Source {
  private readonly url: string;

  constructor(url: string) {
    this.url = url;
  }

  getKey(): string {
    return this.url;
  }

  async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
    const headers = new Headers({ Range: `bytes=${offset}-${offset + length - 1}` });
    const token = (await ensureFreshToken()) || getKeycloak().token;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const resp = await fetch(this.url, { headers, signal });
    if (!resp.ok) throw new Error(`Reading ${this.url}: ${resp.status} ${resp.statusText}`);
    let data = await resp.arrayBuffer();
    // A server that ignores Range sends the whole archive: keep the part asked for.
    if (resp.status === 200 && data.byteLength > length) data = data.slice(offset, offset + length);
    return {
      data,
      etag: resp.headers.get('ETag') ?? undefined,
      cacheControl: resp.headers.get('Cache-Control') ?? undefined,
    };
  }
}

/** A layer's vector tiles (ADR-0026): the archive's URL, and its one source layer, named
 * after the dataset. */
export interface LayerTiles {
  url: string;
  sourceLayer: string;
}

/** A layer's archive, registered with the protocol: add it to a map as
 * `{ type: 'vector', url: `pmtiles://${tiles.url}` }`. */
export function layerTiles(project: string, layer: string): LayerTiles {
  const url =
    `${CONTROL_PLANE_URL}/v1/projects/${encodeURIComponent(project)}` +
    `/datasets/${encodeURIComponent(layer)}/tiles.pmtiles`;
  pmtilesProtocol.add(new PMTiles(new AuthedSource(url)));
  return { url, sourceLayer: layer };
}
