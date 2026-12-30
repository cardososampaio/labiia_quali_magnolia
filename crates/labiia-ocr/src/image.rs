//! A page in shades of grey.

use crate::Error;

/// More than the interface ever sends (24 million): a guard, not a choice.
const MAX_PIXELS: u64 = 60_000_000;

#[derive(Clone)]
pub struct Page {
    pub width: usize,
    pub height: usize,
    /// One byte a pixel, with nothing between the rows.
    pub grey: Vec<u8>,
}

impl Page {
    pub fn from_png(bytes: &[u8]) -> Result<Page, Error> {
        let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
        decoder.set_transformations(png::Transformations::normalize_to_color8());
        let mut reader = decoder.read_info().map_err(|_| Error::Image)?;
        let (width, height) = (reader.info().width as u64, reader.info().height as u64);
        if width == 0 || height == 0 || width * height > MAX_PIXELS {
            return Err(Error::Image);
        }
        let mut data = vec![0; reader.output_buffer_size().ok_or(Error::Image)?];
        let info = reader.next_frame(&mut data).map_err(|_| Error::Image)?;
        let channels = info.color_type.samples();
        let grey = data[..info.buffer_size()]
            .chunks_exact(channels)
            .map(|p| if channels < 3 { p[0] } else { ((p[0] as u32 * 299 + p[1] as u32 * 587 + p[2] as u32 * 114 + 500) / 1000) as u8 })
            .collect();
        Ok(Page { width: info.width as usize, height: info.height as usize, grey })
    }

    /// Turned clockwise by quarters.
    pub fn turned(&self, quarters: u8) -> Page {
        let (w, h) = (self.width, self.height);
        let (width, height) = if quarters % 2 == 1 { (h, w) } else { (w, h) };
        let mut grey = Vec::with_capacity(w * h);
        for y in 0..height {
            for x in 0..width {
                let (ox, oy) = match quarters % 4 {
                    1 => (y, h - 1 - x),
                    2 => (w - 1 - x, h - 1 - y),
                    3 => (w - 1 - y, x),
                    _ => (x, y),
                };
                grey.push(self.grey[oy * w + ox]);
            }
        }
        Page { width, height, grey }
    }

    /// Made smaller (or larger): each point is the mean of those it covers.
    pub(crate) fn resized(&self, width: usize, height: usize) -> Vec<f32> {
        let span = |i: usize, from: usize, to: usize| {
            let a = (i * from / to).min(from - 1);
            a..((i + 1) * from).div_ceil(to).clamp(a + 1, from)
        };
        let mut out = Vec::with_capacity(width * height);
        for y in 0..height {
            let ys = span(y, self.height, height);
            for x in 0..width {
                let xs = span(x, self.width, width);
                let count = xs.len() * ys.len();
                let sum: u32 = ys.clone().flat_map(|row| &self.grey[row * self.width + xs.start..row * self.width + xs.end]).map(|&v| v as u32).sum();
                out.push(sum as f32 / count as f32);
            }
        }
        out
    }

    /// The shade between pixels.
    pub(crate) fn at(&self, x: f32, y: f32) -> f32 {
        let x = x.clamp(0.0, (self.width - 1) as f32);
        let y = y.clamp(0.0, (self.height - 1) as f32);
        let (a, b) = (x as usize, y as usize);
        let (c, d) = ((a + 1).min(self.width - 1), (b + 1).min(self.height - 1));
        let (fx, fy) = (x - a as f32, y - b as f32);
        let v = |x: usize, y: usize| self.grey[y * self.width + x] as f32;
        (v(a, b) * (1.0 - fx) + v(c, b) * fx) * (1.0 - fy) + (v(a, d) * (1.0 - fx) + v(c, d) * fx) * fy
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn four_quarters_bring_the_page_back() {
        let page = Page { width: 3, height: 2, grey: vec![1, 2, 3, 4, 5, 6] };
        assert_eq!(page.turned(1).grey, [4, 1, 5, 2, 6, 3]);
        assert_eq!(page.turned(2).grey, [6, 5, 4, 3, 2, 1]);
        let back = page.turned(1).turned(3);
        assert_eq!((back.width, back.height, back.grey), (3, 2, page.grey));
    }

    #[test]
    fn what_is_not_a_png_is_refused() {
        assert_eq!(Page::from_png(b"not a picture").err(), Some(Error::Image));
    }
}
