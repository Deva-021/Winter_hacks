"""Generate a reusable wedding stage as Blender geometry and export glTF."""
import math
from pathlib import Path

import bpy

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)


def material(name, rgb, metal=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*rgb, 1)
    m.use_nodes = True
    shader = m.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*rgb, 1)
    shader.inputs["Metallic"].default_value = metal
    return m


def shape(op, material, pos, scale):
    op(location=pos)
    obj = bpy.context.object
    obj.scale = scale
    obj.data.materials.append(material)
    return obj


gold = material("Brushed brass", (.64, .37, .10), .72)
red = material("Oxblood roses", (.42, .025, .065))
rose = material("Peach roses", (.88, .34, .22))
leaf = material("Evergreen", (.07, .19, .10))
ivory = material("Champagne upholstery", (.92, .75, .52))
for x in (-6, 6):
    shape(bpy.ops.mesh.primitive_cylinder_add, gold, (x, 0, 4), (.22, .22, 4))
for i in range(43):
    angle = math.pi * i / 42
    x, z = math.cos(angle) * 6, 7 + math.sin(angle) * 3.8
    shape(bpy.ops.mesh.primitive_uv_sphere_add, leaf, (x, 0, z), (.48, .47, .38))
    shape(bpy.ops.mesh.primitive_ico_sphere_add, rose if i % 3 else red,
          (x, -.32, z + math.sin(i * 4) * .37), (.24, .24, .23))
for x in (-1.45, 1.45):
    shape(bpy.ops.mesh.primitive_cube_add, gold, (x, .6, 1.4), (1.05, .72, .20))
    shape(bpy.ops.mesh.primitive_uv_sphere_add, ivory, (x, .58, 1.72), (1, .72, .29))
    shape(bpy.ops.mesh.primitive_uv_sphere_add, ivory, (x, 1.06, 2.12), (.93, .25, .72))
path = Path(__file__).resolve().parents[1] / "frontend/public/venue-decor.glb"
bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB")
