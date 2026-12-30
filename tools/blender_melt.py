"""Blender headless: slije model z prorostlých kousků do jednoho hladkého povrchu.

    blender -b --factory-startup --python tools/blender_melt.py -- ZDROJ.glb VYSTUP.glb '{"faces": 6000}'

Modely Poly by Google jsou slepené z kusů, které se protínají: na švech by textura
skákala a při ohnutí by kusy vyjížděly ze sebe. Voxelový remesh je spojí a decimace
vrátí rozumný počet ploch. Volá ho tools/make_dvorek.py, který kusy předem zaoblí. Volby:

    voxel    velikost voxelu v délkách těla
    smooth   počet průchodů vyhlazení
    faces    cílový počet trojúhelníků

Výstup je jen tvar v jednotkovém rámci: délka 1, stojí na y = 0, střed v x/z.
"""
import json
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

src, dst, opts = sys.argv[sys.argv.index("--") + 1:][:3]
opts = {"voxel": 0.006, "smooth": 4, "faces": 6000, **json.loads(opts)}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
bm = bmesh.new()
for ob in [o for o in bpy.data.objects if o.type == "MESH" and o.vertex_groups]:   # bez pomocné koule, kterou se kreslí kosti
    me = ob.data.copy()
    me.transform(ob.matrix_world)
    bm.from_mesh(me)


def frame(bm):
    lo = Vector(min(v.co[k] for v in bm.verts) for k in range(3))
    hi = Vector(max(v.co[k] for v in bm.verts) for k in range(3))
    bm.transform(Matrix.Scale(1 / (hi.y - lo.y), 4)
                 @ Matrix.Translation((-(lo.x + hi.x) / 2, -(lo.y + hi.y) / 2, -lo.z)))


frame(bm)
bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

me = bpy.data.meshes.new("Tvar")
bm.to_mesh(me)
ob = bpy.data.objects.new("Tvar", me)
bpy.context.scene.collection.objects.link(ob)
for other in [o for o in bpy.data.objects if o is not ob]:
    bpy.data.objects.remove(other)
m = ob.modifiers.new("Remesh", "REMESH")
m.mode, m.voxel_size = "VOXEL", opts["voxel"]
m = ob.modifiers.new("Smooth", "SMOOTH")
m.factor, m.iterations = 0.5, opts["smooth"]
count = len(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.polygons) * 2
m = ob.modifiers.new("Decimate", "DECIMATE")
m.ratio, m.use_symmetry, m.symmetry_axis = min(1, opts["faces"] / count), True, "X"
m.use_collapse_triangulate = True
me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
ob.modifiers.clear()
bm = bmesh.new()
bm.from_mesh(me)
frame(bm)
bm.to_mesh(me)
ob.data = me
for p in me.polygons:
    p.use_smooth = True
bpy.ops.export_scene.gltf(filepath=dst, export_format="GLB", export_materials="NONE", export_texcoords=False)
print(f"MELT {dst}: {count} -> {len(me.polygons)} trojuhelniku")
