// Local, diffuse two-bounce transport in centimetres. All geometry comes from
// Camcorder. The live renderer handles distant illumination and primary light.
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <thread>
#include <vector>
using namespace std;

struct Vec {
  float x, y, z;
  float operator[](int i) const { return i == 0 ? x : i == 1 ? y : z; }
  Vec operator+(Vec b) const { return {x + b.x, y + b.y, z + b.z}; }
  Vec operator-(Vec b) const { return {x - b.x, y - b.y, z - b.z}; }
  Vec operator*(float b) const { return {x * b, y * b, z * b}; }
  Vec operator*(Vec b) const { return {x * b.x, y * b.y, z * b.z}; }
  float dot(Vec b) const { return x * b.x + y * b.y + z * b.z; }
  Vec cross(Vec b) const { return {y * b.z - z * b.y, z * b.x - x * b.z, x * b.y - y * b.x}; }
  Vec unit() const { return *this * (1.f / sqrtf(max(1e-24f, dot(*this)))); }
};
struct Triangle {
  Vec a, b, c, pigment;
  float island;
};
struct Point {
  Vec p, n;
  float island, index;
};
struct Pixel {
  unsigned char r, g, b, occlusion;
};
static_assert(sizeof(Triangle) == 52 && sizeof(Point) == 32 && sizeof(Pixel) == 4);
template <class T> vector<T> read(const char *file) {
  ifstream in(file, ios::binary | ios::ate);
  if (!in || in.tellg() % sizeof(T))
    throw "bad bake input";
  vector<T> data(in.tellg() / sizeof(T));
  in.seekg(0);
  in.read((char *)data.data(), data.size() * sizeof(T));
  return data;
}

struct Box {
  Vec lo{1e6, 1e6, 1e6}, hi{-1e6, -1e6, -1e6};
  void add(Vec p) {
    lo = {min(lo.x, p.x), min(lo.y, p.y), min(lo.z, p.z)};
    hi = {max(hi.x, p.x), max(hi.y, p.y), max(hi.z, p.z)};
  }
  bool hits(Vec pos, Vec inv, float distance) const {
    Vec l = (lo - pos) * inv, h = (hi - pos) * inv;
    float near = max(max(min(l.x, h.x), min(l.y, h.y)), max(0.f, min(l.z, h.z)));
    float far = min(min(max(l.x, h.x), max(l.y, h.y)), min(distance, max(l.z, h.z)));
    return near <= far;
  }
};
struct Node {
  Box bounds;
  int left = 0, right = 0, begin = 0, end = 0, axis = 0;
};
struct BVH {
  vector<Triangle> faces;
  vector<Node> nodes;
  int build(int first, int last) {
    int id = nodes.size();
    nodes.emplace_back();
    Node n;
    for (int i = first; i < last; i++) {
      auto &t = faces[i];
      n.bounds.add(t.a);
      n.bounds.add(t.b);
      n.bounds.add(t.c);
    }
    if (last - first <= 8) {
      n.begin = first;
      n.end = last;
      for (int i = first; i < last; i++) {
        auto &t = faces[i];
        t.b = t.b - t.a;
        t.c = t.c - t.a;
      }
    } else {
      Vec d = n.bounds.hi - n.bounds.lo;
      int k = d.x > d.y ? 0 : 1;
      if (d.z > d[k])
        k = 2;
      n.axis = k;
      int mid = (first + last) / 2;
      nth_element(faces.begin() + first, faces.begin() + mid, faces.begin() + last,
                  [k](const Triangle &a, const Triangle &b) {
                    return a.a[k] + a.b[k] + a.c[k] < b.a[k] + b.b[k] + b.c[k];
                  });
      n.left = build(first, mid);
      n.right = build(mid, last);
    }
    nodes[id] = n;
    return id;
  }
  const Triangle *intersect(Vec p, Vec ray, float &limit, bool any = false) const {
    const Triangle *hit = nullptr;
    const auto invD = [](float d) { return fabsf(d) < 1e-15f ? 1e15f : 1.f / d; };
    Vec inv{invD(ray.x), invD(ray.y), invD(ray.z)};
    int stack[64] = {}, count = 1;
    while (count) {
      const auto &n = nodes[stack[--count]];
      if (!n.bounds.hits(p, inv, limit))
        continue;
      if (n.left) {
        const bool reverse = ray[n.axis] < 0;
        stack[count++] = reverse ? n.left : n.right;
        stack[count++] = reverse ? n.right : n.left;
        continue;
      }
      for (int i = n.begin; i < n.end; i++) {
        const auto &t = faces[i];
        Vec h = ray.cross(t.c), s = p - t.a;
        float det = t.b.dot(h);
        if (fabsf(det) < 1e-10f)
          continue;
        float u = s.dot(h) / det;
        if (u < 0 || u > 1)
          continue;
        Vec q = s.cross(t.b);
        float v = ray.dot(q) / det;
        if (v < 0 || u + v > 1)
          continue;
        float dist = t.c.dot(q) / det;
        if (dist > .0003f && dist < limit) {
          if (any)
            return &t;
          limit = dist;
          hit = &t;
        }
      }
    }
    return hit;
  }
};
struct Hemisphere {
  Vec n, x, y;
  Hemisphere(Vec normal) : n(normal) {
    x = n.cross(fabsf(n.x) > .8f ? Vec{0, 1, 0} : Vec{1, 0, 0}).unit();
    y = n.cross(x);
  }
  Vec sample(float u, float v) const {
    float r = sqrtf(u), a = 6.2831853f * v;
    return x * (r * cosf(a)) + y * (r * sinf(a)) + n * sqrtf(1 - u);
  }
};
constexpr int rays = 96;
const Vec sun = Vec{-90, 63, 31}.unit();
const Vec white{1, 1, 1};
const float epsilon = .002f;
Pixel bake(const Point &s, const BVH &scene) {
  Hemisphere basis(s.n);
  float blocked = 0;
  Vec indirect{};
  // Give coincident vertices identical stratified paths, including seam duplicates.
  unsigned seed =
      unsigned((s.p.x + 20) * 3971) ^ unsigned((s.p.y + 20) * 5227) ^ unsigned((s.p.z + 20) * 1777);
  auto random = [&]() {
    seed = 1664525u * seed + 1013904223u;
    return float(seed >> 8) / 16777216.f;
  };
  float spin = random();
  for (int i = 0; i < rays; i++) {
    Vec dir = basis.sample((i + .5f) / rays, spin + .61803399f * i);
    Vec origin = s.p + s.n * epsilon;
    float weight = 1;
    Vec throughput = white;
    for (int depth = 0; depth < 2; depth++) {
      float t = 1.8f;
      const auto *face = scene.intersect(origin, dir, t);
      if (!face) {
        if (depth > 0)
          indirect = indirect + throughput * weight;
        break;
      }
      // Blend into the room probes at larger separations.
      float falloff = 1.f / (1.f + 4 * t * t);
      if (depth == 0)
        blocked += falloff;
      else
        indirect = indirect + throughput * (weight * (1 - falloff));
      weight *= falloff;
      Vec n = face->b.cross(face->c).unit();
      if (n.dot(dir) > 0)
        break; // inside an intersecting solid
      origin = origin + dir * t + n * epsilon;
      throughput = throughput * face->pigment;
      float facing = n.dot(sun), reach = 24;
      if (facing > 0 && !scene.intersect(origin, sun, reach, true))
        indirect = indirect + throughput * Vec{1, .87, .72} * (weight * facing * 1.9f);
      if (depth == 1)
        indirect = indirect + throughput * weight;
      else
        dir = Hemisphere(n).sample(random(), random());
    }
  }
  auto encode = [](float value) { return (unsigned char)roundf(255 * sqrtf(clamp(value / rays, 0.f, 1.f))); };
  return {encode(indirect.x), encode(indirect.y), encode(indirect.z),
          (unsigned char)roundf(255 * blocked / rays)};
}

int main(int argc, char **argv) {
  if (argc != 3)
    return 1;
  const int atlas = atoi(argv[1]), vertices = atoi(argv[2]);
  auto points = read<Point>("points");
  BVH scenes[4];
  for (auto t : read<Triangle>("triangles"))
    scenes[int(t.island)].faces.push_back(t);
  for (auto &scene : scenes)
    scene.build(0, scene.faces.size());
  vector<Pixel> pixels(atlas + vertices);
  atomic<size_t> next{0};
  const auto start = chrono::steady_clock::now();
  vector<thread> workers;
  for (unsigned i = 0; i < clamp(thread::hardware_concurrency(), 1u, 8u); i++)
    workers.emplace_back([&] {
      for (;;) {
        size_t a = next.fetch_add(64);
        if (a >= points.size())
          break;
        for (size_t j = a; j < min(a + 64, points.size()); j++) {
          const auto &s = points[j];
          int idx = s.index < 0 ? atlas - 1 - int(s.index) : int(s.index);
          pixels.at(idx) = bake(s, scenes[int(s.island)]);
        }
      }
    });
  for (auto &w : workers)
    w.join();
  printf("%zu primary rays plus bounces and visibility tests, %.2fs\n", points.size() * rays,
         chrono::duration<double>(chrono::steady_clock::now() - start).count());
  ofstream out("result", ios::binary);
  out.write((char *)pixels.data(), pixels.size() * sizeof(Pixel));
  return out ? 0 : 1;
}
