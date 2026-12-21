import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { MediaService } from '../media/media.service.js';

const WIDTH = 1440;
const HEIGHT = 900;
const MAX_BYTES = 10 * 1024 * 1024;

async function get(url: string) {
  const res = await fetch(url, { signal: AbortSignal.timeout(40_000) });
  if (!res.ok) throw new Error(`responded ${res.status}`);
  return res;
}

async function picture(url: string) {
  const res = await get(url);
  if (!res.headers.get('content-type')?.startsWith('image/')) {
    throw new Error('did not return a picture');
  }
  const body = Buffer.from(await res.arrayBuffer());
  if (body.length > MAX_BYTES) throw new Error('returned a huge picture');
  return body;
}

/** Free services that photograph a public page, no account needed; tried in order. */
const CAMERAS: { name: string; shoot: (url: string) => Promise<Buffer> }[] = [
  {
    // Sharpest, but only a few pictures a day are free.
    name: 'Microlink',
    async shoot(url) {
      const query = new URLSearchParams({
        url,
        meta: 'false',
        screenshot: 'true',
        'screenshot.type': 'jpeg',
        'viewport.width': String(WIDTH),
        'viewport.height': String(HEIGHT),
        'viewport.deviceScaleFactor': '1',
        waitForTimeout: '3000', // lets opening animations finish
      });
      const res = await get(`https://api.microlink.io/?${query}`);
      const { data } = (await res.json()) as {
        data?: { screenshot?: { url?: string } };
      };
      if (!data?.screenshot?.url) throw new Error('returned no picture');
      return picture(data.screenshot.url);
    },
  },
  {
    // Its pictures are always PNG, so this one is smaller to load quickly.
    name: 'thum.io',
    shoot: (url) =>
      picture(
        `https://image.thum.io/get/noanimate/width/1200/crop/750/wait/3/${url}`,
      ),
  },
];

/** Photographs a project's website for its card and keeps the picture in our own storage. */
@Injectable()
export class SitePreviewService {
  private readonly logger = new Logger(SitePreviewService.name);

  constructor(private readonly media: MediaService) {}

  async capture(url: string) {
    const { hostname } = new URL(url);
    // For a site that doesn't exist, the services would photograph an error page.
    await lookup(hostname).catch(() => {
      throw new BadRequestException(
        `Couldn't find ${hostname}. Check the address.`,
      );
    });
    for (const camera of CAMERAS) {
      let buffer: Buffer;
      try {
        buffer = await camera.shoot(url);
      } catch (err) {
        this.logger.warn(`${camera.name}: ${(err as Error).message}`);
        continue;
      }
      const file = await this.media.addPhoto(
        { buffer, originalname: hostname.replaceAll('.', '-') },
        'previews',
      );
      return { url: file.url };
    }
    throw new BadGatewayException(
      "Couldn't get a picture of that site. Try again later, or upload your own.",
    );
  }
}
