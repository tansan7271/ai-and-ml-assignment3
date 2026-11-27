# Quaternius 마네킹을 뷰어 규칙에 맞춰 docs/assets/mannequin.glb로 굽는다 (Blender에서 실행)
#   Blender -b --factory-startup -P bake_open_mannequin.py -- <UAL1_Standard.glb> <출력.glb>
# 하는 일: 뼈 이름을 docs/js/mannequin.js 이름으로 바꿈, T자세에서 팔을 내린 자세를 쉬는 자세로 굳힘, 발바닥을 y = 0에,
# 손가락·끝 뼈·spine_02의 가중치를 이웃 뼈로 합침, 겹친 꼭짓점을 합쳐 음영을 부드럽게, 재질을 main / joint 두 개로,
# 쉬는 자세 관절 33개를 rig 노드 extras에
import bpy, bmesh, sys, json
from mathutils import Vector, Matrix

src, out = sys.argv[sys.argv.index('--') + 1:][:2]

# 원본 뼈 → 뷰어 뼈
RENAME = {
    'pelvis': 'hips', 'spine_01': 'spine', 'spine_03': 'chest', 'neck_01': 'neck', 'Head': 'head',
    'clavicle_l': 'shoulder_L', 'upperarm_l': 'upper_arm_L', 'lowerarm_l': 'forearm_L', 'hand_l': 'hand_L',
    'clavicle_r': 'shoulder_R', 'upperarm_r': 'upper_arm_R', 'lowerarm_r': 'forearm_R', 'hand_r': 'hand_R',
    'thigh_l': 'thigh_L', 'calf_l': 'shin_L', 'foot_l': 'foot_L', 'ball_l': 'toe_L',
    'thigh_r': 'thigh_R', 'calf_r': 'shin_R', 'foot_r': 'foot_R', 'ball_r': 'toe_R',
}
INV = {v: k for k, v in RENAME.items()}
SPLIT = ('spine_02', 'spine_01', 'spine_03')   # 가운데 척추 뼈는 위아래 뼈에 반씩 나눈다

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.name == 'Mannequin')
for o in list(bpy.context.scene.objects):
    if o not in (arm, body):
        bpy.data.objects.remove(o)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
arm.animation_data_clear()
for pb in arm.pose.bones:
    pb.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()

# ---------- 1) 쉬는 자세: 팔을 몸 옆으로 내림 (Blender 좌표: z 위, 사람은 -y를 봄, +x가 사람의 왼쪽) ----------
def aim(name, d):
    p = arm.pose.bones[INV[name]]
    mw = arm.matrix_world
    h, t = mw @ p.head, mw @ p.tail
    q = (t - h).normalized().rotation_difference(Vector(d).normalized())
    p.matrix = mw.inverted() @ Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ mw @ p.matrix
    bpy.context.view_layer.update()


for s, sx in (('L', 1), ('R', -1)):
    aim(f'upper_arm_{s}', (sx * 0.2, 0.02, -1))
    aim(f'forearm_{s}', (sx * 0.12, -0.08, -1))

# 지금 자세를 표면에 굳히고 쉬는 자세로 삼은 뒤 다시 뼈에 묶는다
bpy.context.view_layer.objects.active = body
for md in list(body.modifiers):
    if md.type == 'ARMATURE':
        bpy.ops.object.modifier_apply(modifier=md.name)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='POSE')
bpy.ops.pose.select_all(action='SELECT')
bpy.ops.pose.armature_apply()
bpy.ops.object.mode_set(mode='OBJECT')
body.modifiers.new('Armature', 'ARMATURE').object = arm

# ---------- 2) 버리는 뼈의 가중치를 합친다 ----------
vg = body.vertex_groups


def add_weights(src_name, dst_name, f=1.0):
    if src_name not in vg:
        return
    gi = vg[src_name].index
    dst = vg.get(dst_name) or vg.new(name=dst_name)
    for v in body.data.vertices:
        for g in v.groups:
            if g.group == gi and g.weight > 0:
                dst.add([v.index], g.weight * f, 'ADD')


add_weights(SPLIT[0], SPLIT[1], 0.5)
add_weights(SPLIT[0], SPLIT[2], 0.5)
for b in arm.data.bones:
    if b.name in RENAME or b.name == SPLIT[0]:
        continue
    p = b.parent
    while p and p.name not in RENAME:
        p = p.parent
    if p:
        add_weights(b.name, p.name)   # 손가락 → 손, 발끝 → 발가락, root는 부모가 없어 버린다

# ---------- 3) 발바닥을 바닥에, 쉬는 자세 관절 33개 ----------
bpy.context.view_layer.update()
arm.location.z -= min((body.matrix_world @ v.co).z for v in body.data.vertices)
bpy.context.view_layer.update()


def bh(n): return arm.matrix_world @ arm.data.bones[n].head_local
def B(name): return bh(INV[name])


P = [None] * 33
for s, x, i in (('L', 'l', 0), ('R', 'r', 1)):
    P[11 + i], P[13 + i], P[15 + i] = B(f'upper_arm_{s}'), B(f'forearm_{s}'), B(f'hand_{s}')
    P[17 + i], P[19 + i], P[21 + i] = bh(f'pinky_01_{x}'), bh(f'index_01_{x}'), bh(f'thumb_01_{x}')
    P[23 + i], P[25 + i], P[27 + i] = B(f'thigh_{s}'), B(f'shin_{s}'), B(f'foot_{s}')
    # 뒤꿈치·발끝: 발 꼭짓점 중 바닥 가까운 것의 가장 뒤·앞
    gi = {vg[INV[f'foot_{s}']].index, vg[INV[f'toe_{s}']].index}
    low = [body.matrix_world @ v.co for v in body.data.vertices
           if sum(g.weight for g in v.groups if g.group in gi) > 0.5]
    low = [p for p in low if p.z < 0.06]
    heel, toe = max(low, key=lambda p: p.y), min(low, key=lambda p: p.y)
    cx = sum(p.x for p in low) / len(low)
    P[29 + i] = Vector(((P[27 + i].x + cx) / 2, heel.y - 0.01, 0.03))
    P[31 + i] = Vector((toe.x, toe.y + 0.015, 0.025))
# 얼굴 점은 mannequin.js가 두 귀(7, 8)의 좌우 방향만 쓴다. 나머지는 자리만 채운다
hd, nk = B('head'), B('neck')
hd = hd + (hd - nk).normalized() * 0.06
P[0] = hd + Vector((0, -0.1, 0))
for i in range(3):
    P[1 + i], P[4 + i] = hd + Vector((0.03, -0.09, 0.03)), hd + Vector((-0.03, -0.09, 0.03))
P[7], P[8] = hd + Vector((0.075, 0, 0)), hd + Vector((-0.075, 0, 0))
P[9], P[10] = hd + Vector((0.025, -0.09, -0.04)), hd + Vector((-0.025, -0.09, -0.04))
gl = []
for p in P:
    gl += [round(p.x, 5), round(p.z, 5), round(-p.y, 5)]   # Blender → glTF (x, z, -y)
arm['rest_landmarks'] = json.dumps(gl)

# ---------- 4) 뼈 정리, 재질, 내보내기 ----------
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
eb[SPLIT[2]].parent = eb[SPLIT[1]]
for b in list(eb):
    if b.name not in RENAME:
        eb.remove(b)
for k, v in RENAME.items():
    eb[k].name = v
bpy.ops.object.mode_set(mode='OBJECT')
for g in list(vg):
    if g.name in RENAME:
        g.name = RENAME[g.name]
    elif g.name not in INV:
        vg.remove(g)
bpy.context.view_layer.objects.active = body
bpy.ops.object.vertex_group_limit_total(group_select_mode='ALL', limit=4)
bpy.ops.object.vertex_group_normalize_all(lock_active=False)

# 같은 자리에 겹친 꼭짓점을 합쳐 조각 경계의 각진 음영을 없앤다 (재질 경계는 glb에서 다시 나뉜다)
bm = bmesh.new()
bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(body.data)
bm.free()

# 원본 재질 M_Main / M_Joints → main / joint (색은 뷰어가 칠한다)
for i, m in enumerate(body.data.materials):
    m.name = 'joint' if m.name == 'M_Joints' else 'main'
while body.data.uv_layers:
    body.data.uv_layers.remove(body.data.uv_layers[0])
body.name, arm.name = 'body', 'rig'

bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
body.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False,
                          export_extras=True, export_texcoords=False, export_yup=True, export_skins=True,
                          export_morph=False, export_draco_mesh_compression_enable=False)
print('baked', out, len(body.data.vertices), 'vertices')
